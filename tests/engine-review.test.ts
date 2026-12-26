// Combo trainer T2 (docs/superpowers/plans/2026-12-07-combo-trainer-t2.md): the review (review.ts) over small built streams, then over a
// scripted human's run on the dummy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { agreementOf, attemptSpan, holdersOf, idleOf, keptUpList, keptUpOf, outputOf, procList, procsOf, reviewOf, serverRefusalsOf } from "../src/engine/review.ts";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, step } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { advisorOf, type Advice } from "../src/engine/advice.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { barOf } from "../src/training/actionBar.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { AdvisedCast, StreamEvent } from "../src/engine/stream.ts";

const DK = ROTATIONS["deathknight:tank"]!, DRUID = ROTATIONS["druid:healer"]!;
const IT = 49909, PS = 49921, HS = 55262, DS = 49924, BS = 49930, IBF = 48792;
const DUMMY = 0, ME = 1, VALDRIS = 2, DURGUR = 3;
const SPAN = { from: 10000, to: 20000 };

const adv = (entry: string, spell: number, target = DUMMY): AdvisedCast => ({ entry, spell, target });
const cast = (at: number, spell: number, advised: AdvisedCast, extra: { target?: number | null; fit?: boolean } = {}): StreamEvent =>
  ({ t: at, e: "clientCast", unit: ME, at, spell, target: extra.target === undefined ? DUMMY : extra.target, advised, ...(extra.fit !== undefined ? { fit: extra.fit } : {}) });
const advice = (at: number, locked: boolean, now: string | null): StreamEvent =>
  ({ t: at, e: "advice", unit: ME, at, locked, ...(now ? { now: { entry: now, spell: 1, target: DUMMY } } : {}) });

test("attemptSpan: from the countdown's end, or the first combat before it", () => {
  assert.deepEqual(attemptSpan([], 10000, 70000), { from: 10000, to: 70000 });
  assert.deepEqual(attemptSpan([{ t: 9500, e: "combat", on: true }], 10000, 70000), { from: 9500, to: 70000 });
  assert.deepEqual(attemptSpan([{ t: 12000, e: "combat", on: true }], 10000, 70000), { from: 10000, to: 70000 });
});

test("agreement: the advised spell, the confusion list, an off entry's spell, spells the rotation does not name, the span", () => {
  const events = [
    cast(9000, IT, adv("icy-touch", IT)),
    cast(10000, IT, adv("icy-touch", IT)),
    cast(11500, PS, adv("plague-strike", PS)),
    cast(13000, HS, adv("icy-touch", IT)),
    cast(14500, BS, adv("death-strike", DS)),
    cast(16000, HS, adv("heart-strike", HS)),
    cast(16500, IBF, { entry: null }),
    cast(18000, HS, adv("icy-touch", IT)),
    cast(19500, DS, { entry: null, hold: "target" }),
  ];
  const a = agreementOf(events, ME, DK, SPAN);
  assert.equal(a.casts, 7, "the one before the span and the one the rotation does not name are out");
  assert.equal(a.agreed, 3);
  assert.equal(a.exact, 3);
  assert.equal(a.fit, null);
  assert.deepEqual(a.confusion, [
    { advised: "icy-touch", spell: HS, off: false, count: 2 },
    { advised: "death-strike", spell: BS, off: true, count: 1 },
    { advised: null, hold: "target", spell: DS, off: false, count: 1 },
  ]);
  assert.deepEqual(a.others, [{ spell: IBF, count: 1 }]);
});

test("a healer's agreement: fit is the headline, the exact pick beside it; a self entry's exact is its spell", () => {
  const REJUV = 48441, NOURISH = 50464, BARKSKIN = 22812;
  const events = [
    cast(10000, REJUV, adv("rejuvenation-main-tank", REJUV, VALDRIS), { target: VALDRIS, fit: true }),
    cast(11500, REJUV, adv("rejuvenation-main-tank", REJUV, VALDRIS), { target: DURGUR, fit: true }),
    cast(13000, NOURISH, adv("rejuvenation-main-tank", REJUV, VALDRIS), { target: VALDRIS, fit: false }),
    cast(14500, BARKSKIN, adv("barkskin", BARKSKIN, ME), { target: VALDRIS, fit: true }),
  ];
  const a = agreementOf(events, ME, DRUID, SPAN);
  assert.deepEqual([a.casts, a.agreed, a.fit, a.exact], [4, 3, 3, 2]);
});

test("exact: a spell that takes no unit target (castable.ts drops it: cast.ts takesUnitTarget) matches by its spell, at the aim too", () => {
  const PAL = ROTATIONS["paladin:tank"]!, HOLY_SHIELD = 48952, DIVINE_PLEA = 54428, SOR = 61411;
  const events = [
    cast(10000, HOLY_SHIELD, adv("holy-shield", HOLY_SHIELD), { target: ME }),
    cast(11500, DIVINE_PLEA, adv("divine-plea", DIVINE_PLEA), { target: null }),
    cast(13000, SOR, adv("shield-of-righteousness", SOR), { target: VALDRIS }),
  ];
  const a = agreementOf(events, ME, PAL, SPAN);
  assert.deepEqual([a.casts, a.agreed, a.exact], [3, 3, 2], "Holy Shield and Divine Plea land on him whatever was named; Shield of Righteousness at another unit is not exact");
});

test("the server's refusals in the span, by spell, reason and result", () => {
  const events: StreamEvent[] = [
    { t: 9950, e: "castFailed", unit: ME, spell: HS, reason: "runes" },
    { t: 10050, e: "castFailed", unit: ME, spell: HS, reason: "runes" },
    { t: 10100, e: "castFailed", unit: ME, spell: HS, reason: "runes" },
    { t: 10150, e: "castFailed", unit: ME, spell: IT, reason: "cooldown" },
    { t: 10200, e: "castFailed", unit: 5, spell: IT, reason: "cooldown" },
  ];
  assert.deepEqual(serverRefusalsOf(events, ME, SPAN), [{ spell: HS, reason: "runes", count: 2 }, { spell: IT, reason: "cooldown", count: 1 }]);
});

test("idle: free with a cast now and none of his begun, in combat and alive", () => {
  const events: StreamEvent[] = [
    advice(9000, false, "icy-touch"),
    { t: 10000, e: "combat", on: true },
    cast(10300, IT, adv("icy-touch", IT)),
    advice(10350, true, null),
    advice(11850, false, "plague-strike"),
    cast(12000, PS, adv("plague-strike", PS)),
    advice(12050, true, "rune-strike"),
    advice(13550, false, null),
    advice(14000, false, "heart-strike"),
    { t: 15000, e: "death", unit: ME },
    { t: 16000, e: "combat", on: false },
  ];
  const idle = idleOf(events, ME, SPAN);
  assert.equal(idle.ms, 300 + 150 + 1000, "10000–10300 (the advice of 9000 still stands), 11850–12000, 14000 to his death");
  assert.equal(idle.combatMs, 5000, "combat 10000–16000, alive until 15000");
});

test("the proc and kept-up lists from the rotations' data, per spec (pinned)", () => {
  const procs = (spec: string) => procList(ROTATIONS[spec]!).map((p) => [p.aura, p.entry, p.spell]);
  assert.deepEqual(procs("deathknight:tank"), [[56817, "rune-strike", 56815]], "Rune Strike's window, its CasterAuraSpell");
  assert.deepEqual(procs("paladin:tank"), []);
  assert.deepEqual(procs("druid:healer"), [[17116, "healing-touch-swiftness", 48378], [16870, "lifebloom-clearcasting", 48451]]);
  assert.deepEqual(procs("priest:healer"), [[14751, "divine-hymn", 64843]], "Borrowed Time's entry is off");
  const kept = (spec: string) => keptUpList(ROTATIONS[spec]!).map((k) => [k.aura, k.holder]);
  assert.deepEqual(kept("deathknight:tank"), [[55095, "aim"], [55078, "aim"]]);
  assert.deepEqual(kept("paladin:tank"), [[48952, "self"], [53601, "self"]], "Holy Shield's auras land on the caster (open question 1)");
  // Regrowth on the main tank (regrowth-main-tank) is the tank profile's and off since 684df9f; the raid profile's Regrowth goes to the hurt.
  assert.deepEqual(kept("druid:healer"), [[48441, "mainTank"], [48451, "mainTank"]]);
  assert.deepEqual(kept("priest:healer"), [[48066, "mainTank"], [48168, "self"]]);
  assert.ok(!keptUpList(ROTATIONS["priest:healer"]!).some((k) => k.aura === 48113), "Prayer of Mending jumps: its data applies no aura of its own");
});

test("proc windows: used when the entry's spell began inside (its end included); an unused window still open at the end is not counted", () => {
  const CC = 16870, LB = 48451;
  const aura = (t: number, on: boolean): StreamEvent => ({ t, e: "aura", unit: ME, spell: CC, on, source: ME });
  const events = [
    aura(10000, true), cast(10500, LB, adv("lifebloom-clearcasting", LB, VALDRIS), { target: VALDRIS, fit: true }), aura(10500, false),
    aura(12000, true), aura(27000, false),
    aura(30000, true),
  ];
  const p = procsOf(events, ME, DRUID, { from: 10000, to: 40000 }).find((x) => x.aura === CC)!;
  assert.deepEqual([p.windows, p.used], [2, 1]);
});

test("kept up: his own aura on its holder in combat; a refresh changes nothing; another's does not count; its lapses", () => {
  const FF = 55095, OTHER = 7;
  const ff = (t: number, on: boolean, source = ME): StreamEvent => ({ t, e: "aura", unit: DUMMY, spell: FF, on, source });
  const events: StreamEvent[] = [
    { t: 0, e: "spawn", unit: DUMMY, name: "dummy", kind: "boss", pos: { x: 0, y: 0 }, hp: 1 },
    { t: 10000, e: "combat", on: true },
    ff(11000, true), ff(12000, true), ff(16000, false), ff(18000, true),
    ff(19000, true, OTHER), ff(19500, false, OTHER),
    { t: 20000, e: "combat", on: false },
  ];
  const holders = holdersOf(events, ME, null);
  assert.deepEqual(holders, { aim: DUMMY, self: ME, mainTank: null });
  const [k] = keptUpOf(events, ME, [{ aura: FF, holder: "aim" }], holders, { from: 10000, to: 30000 });
  assert.equal(k!.uptime, 0.7, "11–16 s and 18–20 s of 10 s in combat");
  assert.equal(k!.lapses, 1);
});
test("output: damage to enemies, effective healing and overheal, damage taken, deaths, his kit's casts, the result", () => {
  const PET = 3;
  const spawn = (unit: number, kind: string): StreamEvent => ({ t: 0, e: "spawn", unit, name: `u${unit}`, kind, pos: { x: 0, y: 0 }, hp: 10 });
  const events: StreamEvent[] = [
    spawn(DUMMY, "boss"), spawn(ME, "player"), spawn(VALDRIS, "player"), spawn(PET, "pet"),
    { t: 10000, e: "combat", on: true },
    { t: 10050, e: "damage", source: ME, unit: DUMMY, spell: HS, amount: 1000 },
    { t: 10100, e: "damage", source: ME, unit: VALDRIS, spell: HS, amount: 500 },
    { t: 10150, e: "damage", source: ME, unit: PET, spell: HS, amount: 500 },
    { t: 10200, e: "damage", source: DUMMY, unit: ME, spell: 6603, amount: 300 },
    // The heal event's amount is the gain (spells/heal.ts l.279): the effective healing; the overheal beside it.
    { t: 10250, e: "heal", source: ME, unit: VALDRIS, spell: 48441, amount: 800, overheal: 200 },
    { t: 10300, e: "spell", unit: ME, spell: HS, target: DUMMY },
    { t: 10350, e: "spell", unit: ME, spell: 12345, target: DUMMY },
    { t: 12000, e: "death", unit: DUMMY },
    { t: 12000, e: "combat", on: false },
    { t: 25000, e: "damage", source: ME, unit: DUMMY, spell: HS, amount: 9999 },
  ];
  assert.deepEqual(outputOf(events, ME, "deathknight:tank", SPAN), {
    combatMs: 2000, damage: 1000, healing: 800, overheal: 200, taken: 300, deaths: 0, result: "boss", casts: [{ spell: HS, count: 1 }],
  });
});

const dummyBook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;

test("a scripted human who presses the advice on the dummy: the review over his run", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, start: "pull", difficulty: "10n", playbook: dummyBook, controlled: "mt" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  const dummy = world.units.find((u) => u.kind === "boss")!;
  const bar = barOf("deathknight:tank");
  me.target = dummy.id;
  while (world.time < 40000) {
    const cast = (me.ai.advice as Advice | null | undefined)?.now?.intent;
    if (!world.run!.counting && cast) applyInputs(world, me, bar, [{ kind: "action", n: bar.spells.indexOf(cast.spell) + 1 }], bossOf("dummy").charms);
    step(world, systems);
  }
  const span = attemptSpan(world.events, world.run!.countdownEnd, world.time);
  const review = reviewOf(world.events, { unit: me.id, spec: "deathknight:tank", rotation: advisorOf(me)!.rotation, span, mainTank: world.run!.mainTank });
  assert.equal(review.name, "Valdris");
  const a = review.agreement;
  assert.equal(a.casts, eventsOf(world.events, "clientCast").filter((e) => e.unit === me.id && e.at >= span.from).length);
  assert.ok(a.casts >= 10, `${a.casts} casts in 30 s`);
  assert.ok(a.agreed / a.casts >= 0.95, `agreement ${a.agreed} of ${a.casts}: ${JSON.stringify(a.confusion)}`);
  assert.ok(review.idle.ms <= 0.05 * review.idle.combatMs, `idle ${review.idle.ms} of ${review.idle.combatMs} ms`);
  assert.deepEqual(review.keptUp.map((k) => k.aura), [55095, 55078]);
  for (const k of review.keptUp) assert.ok(k.uptime > 0.5 && k.uptime <= 1, `${k.aura}: uptime ${k.uptime}`);
  assert.deepEqual(review.procs.map((p) => [p.aura, p.windows]), [[56817, 0]], "the dummy never swings: no Rune Strike window");
  assert.ok(review.output.damage > 0 && review.output.combatMs > 20000);
  assert.equal(review.died, null, "nothing on the dummy kills him");
});

test("his death: its time in the review [Fable, 7 Dec 2026, Q3 (a)]; uptime and output stay per ms of combat, idle time stops at it", () => {
  const spawn = (unit: number, kind: string): StreamEvent => ({ t: 0, e: "spawn", unit, name: `u${unit}`, kind, pos: { x: 0, y: 0 }, hp: 10 });
  const events: StreamEvent[] = [
    spawn(DUMMY, "boss"), spawn(ME, "player"),
    { t: 10000, e: "combat", on: true },
    advice(10000, false, "icy-touch"),
    { t: 14000, e: "death", unit: ME },
    { t: 20000, e: "combat", on: false },
  ];
  const review = reviewOf(events, { unit: ME, spec: "deathknight:tank", rotation: DK, span: SPAN, mainTank: null });
  assert.equal(review.died, 14000);
  assert.deepEqual([review.idle.ms, review.idle.combatMs], [4000, 4000], "idle and its base end at his death");
  assert.equal(review.output.combatMs, 10000, "output per ms of combat, not cut at his death");
  assert.equal(review.output.deaths, 1);
  assert.equal(reviewOf(events, { unit: ME, spec: "deathknight:tank", rotation: DK, span: { from: 10000, to: 13000 }, mainTank: null }).died, null, "a death after the span is not his attempt's");
});

test("the fight's own result stands before the deaths: Valithria is healed, not killed", () => {
  const events = [{ e: "spawn", t: 0, unit: 1, kind: "boss", name: "Valithria" }, { e: "spawn", t: 0, unit: 2, kind: "player", name: "Me" }] as never;
  const span = { from: 0, to: 1000 };
  assert.equal(outputOf(events, 2, "deathknight:tank", span).result, null);
  assert.equal(outputOf(events, 2, "deathknight:tank", span, "boss").result, "boss");
});
