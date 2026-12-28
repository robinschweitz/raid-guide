// The boss timers and the threat meter of the training page: engine/alerts.ts, the bosses' alerts.ts, training/bossmod/.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Alerts, type AlertSet, type AlertSink } from "../src/engine/alerts.ts";
import { BOSSES } from "../src/engine/bosses/index.ts";
import { companionName } from "../src/engine/companions.ts";
import { PETS } from "../src/engine/pet.ts";
import { creatureName } from "../src/engine/names.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import type { StreamEvent } from "../src/engine/stream.ts";
import type { Unit, World } from "../src/engine/types.ts";
import { run } from "../src/engine/world.ts";
import { entryWords, spellsOf } from "../src/training/bossmod/modLabels.ts";
import { MOD_KEY, ModStore } from "../src/training/bossmod/modStore.ts";
import { threatMob, ThreatLog, threatRows } from "../src/training/bossmod/threat.ts";

const FIGHTS = Object.values(BOSSES).filter((module) => !module.lab);
interface Note { what: "bar" | "stop" | "call" | "shout" | "range" | "clear"; key?: string; at?: number; s?: number; who?: readonly number[] | undefined; n?: number | undefined }
function noting(): { sink: AlertSink; notes: Note[] } {
  const notes: Note[] = [];
  return { notes, sink: {
    bar: (key, _, at, s, who) => { notes.push({ what: "bar", key, at, s, who: who === undefined ? undefined : [who] }); }, stop: (key) => { notes.push({ what: "stop", key }); },
    call: (key, _, at, said) => { notes.push({ what: "call", key, at, ...said }); }, shout: (key, _, at, said) => { notes.push({ what: "shout", key, at, ...said }); },
    range: (yards) => { notes.push({ what: "range", ...(yards === null ? {} : { n: yards }) }); }, clear: () => { notes.push({ what: "clear" }); },
  } };
}
const playbook = (id: string): Playbook => JSON.parse(readFileSync(new URL(`../server/playbooks/${id}.json`, import.meta.url), "utf8")) as Playbook;
const unit = (id: number, kind: string, more: Partial<Unit> = {}): Unit => ({ id, kind, name: `U${id}`, alive: true, hp: 100, maxHp: 100, pos: { x: 0, y: 0 }, target: null, threat: [], combatReach: 1, auras: [], ai: {}, ...more }) as unknown as Unit;
const world = (units: Unit[], events: StreamEvent[], time: number, difficulty: World["difficulty"] = "25n"): World => ({ units, events, time, difficulty, combatStart: 0 }) as unknown as World;

test("every fight has its alerts, and every name in them is there in both languages", () => {
  for (const module of FIGHTS) {
    assert.ok(module.alerts, module.id);
    for (const kind of ["bars", "calls", "shouts"] as const) for (const [key, def] of Object.entries(module.alerts[kind])) for (const locale of ["enGB", "deDE"] as const) {
      const words = entryWords(locale, kind, def, { spell: (id) => { assert.ok(id > 0, `${module.id} ${kind}.${key}`); return "Spell"; }, unit: (entry) => creatureName(module, entry, locale) });
      assert.ok(words.trim() && !/[{}]|undefined/.test(words), `${module.id} ${kind}.${key} ${locale}: ${words}`);
    }
    assert.ok(spellsOf([...Object.values(module.alerts.bars), ...Object.values(module.alerts.calls)]).every((id) => Number.isInteger(id)));
  }
});

test("every pet a player can have has a name in both languages", () => {
  for (const kind of Object.keys(PETS)) for (const locale of ["enGB", "deDE"] as const) assert.ok(companionName(unit(9, "pet", { ai: { petKind: kind } } as unknown as Partial<Unit>), locale));
  assert.equal(companionName(unit(9, "pet", { ai: { petKind: "ghoul" } } as unknown as Partial<Unit>), "deDE"), "Auferstandener Ghul");
});

const SET: AlertSet = {
  berserk: { heroic: 300 }, range: { yards: { normal: 10 } },
  bars: { next: { kind: "next", spell: 1, s: 20 } }, calls: { hit: { kind: "on", spell: 1, color: 2 }, soon: { kind: "soon", spell: 1, color: 1 } }, shouts: { you: { kind: "you", spell: 1 } },
  start(a) { a.bar("next", 5); a.callIn(15, "soon"); },
  hear(a, e) { if (e.e === "aura" && e.on && e.spell === 1) { if (a.isMe(e.unit)) a.shout("you"); a.together("hit", e.unit, 3, 0.3, (who) => a.call("hit", { who })); if (a.once("bar", 5)) a.bar("next"); } },
};
const aura = (t: number, who: number): StreamEvent => ({ t, e: "aura", unit: who, spell: 1, on: true, source: 0 }) as StreamEvent;

test("the alerts hear the fight in order: gathered players are told once, what is due comes at its time", () => {
  const me = unit(1, "player", { role: "healer" }), w = world([unit(0, "boss"), me, unit(2, "player"), unit(3, "player")], [aura(6000, 1), aura(6100, 2)], 6200), { sink, notes } = noting(), alerts = new Alerts(SET, w, me, sink);
  alerts.read();
  assert.deepEqual(notes, [
    { what: "range", n: 10 }, { what: "bar", key: "next", at: 0, s: 5, who: undefined }, { what: "shout", key: "you", at: 6000 }, { what: "bar", key: "next", at: 6000, s: 20, who: undefined },
  ]);
  notes.length = 0;
  // Nothing more happens: the two are told 0.3 s after the last, and the warning at its 15 s, however late one looks.
  w.time = 20_000;
  alerts.read();
  assert.deepEqual(notes, [{ what: "call", key: "hit", at: 6400, who: [1, 2] }, { what: "call", key: "soon", at: 15_000 }]);
  alerts.read(true);
  assert.equal(notes.at(-1)!.what, "clear");
});

test("before the pull nothing runs, and berserk counts down in its mode alone", () => {
  const w = world([unit(0, "boss")], [], 5000, "25h"), { sink, notes } = noting(), alerts = new Alerts(SET, w, undefined, sink);
  (w as { combatStart: number | null }).combatStart = null;
  alerts.read();
  assert.equal(notes.length, 0);
  w.combatStart = 6000;
  w.time = 300_000;
  alerts.read();
  assert.deepEqual(notes.filter((n) => n.key === "berserk").map((n) => [n.what, n.at, n.s]), [["bar", 6000, 300], ["call", 126_000, undefined], ["call", 246_000, undefined], ["call", 276_000, undefined], ["call", 296_000, undefined]]);
  assert.ok(!notes.some((n) => n.what === "range"));
});

// Real fights: a bar that says when something comes must be right.
for (const [id, difficulty, seconds, keys] of [["marrowgar", "25n", 40, ["spike"]], ["saurfang", "10h", 45, ["nova", "rune", "boiling", "beasts"]], ["rotface", "10h", 45, ["flood", "spray"]]] as const) {
  test(`${id} ${difficulty}: what the bars say comes when they say`, () => {
    const s = buildScenario({ profile: "rising-gods", playbook: playbook(id), seed: 21, start: "pull", difficulty, consumables: true }), { sink, notes } = noting();
    const me = s.world.units.find((u) => u.kind === "player" && u.role === "healer")!, alerts = new Alerts(BOSSES[id]!.alerts!, s.world, me, sink);
    while (s.world.combatStart === null || s.world.combatStart === undefined || s.world.time < s.world.combatStart + seconds * 1000) { run(s.world, 1000, s.systems); alerts.read(); }
    for (const key of keys) {
      const bars = notes.filter((n) => n.key === key && n.what === "bar").map((n) => ({ at: n.at!, end: n.at! + n.s! * 1000 }));
      assert.ok(bars.length >= 2, `${key}: ${bars.length}`);
      bars.slice(1).forEach((bar, i) => { const late = bar.at - bars[i]!.end; if (bar.at - bars[i]!.at > 500) assert.ok(late > -1500 && late < 5000, `${key} at ${bar.at}: ${late} ms late`); });
    }
  });
}

test("threat: shares of the tank's, the bar to pull at, a second's threat; the player is always listed", () => {
  const tank = unit(1, "player"), me = unit(2, "player", { pos: { x: 30, y: 0 }, target: 0 } as Partial<Unit>), others = [3, 4, 5].map((id) => unit(id, "player")), boss = unit(0, "boss", { target: 1 } as Partial<Unit>);
  boss.threat = [0, 1000, 400, 900, 800, 700];
  const w = world([boss, tank, me, ...others], [], 1000), log = new ThreatLog();
  assert.equal(threatMob(w, me, undefined), boss);
  assert.ok(log.look(w, boss));
  assert.ok(!log.look(w, boss));
  assert.equal(threatRows(w, boss, me, log, 8, "Pull")[1]!.tps, null);
  boss.threat[1] = 5000; boss.threat[2] = 2400;
  w.time = 5000;
  log.look(w, boss);
  const rows = threatRows(w, boss, me, log, 3, "Pull");
  assert.deepEqual(rows.map((r) => [r.unit, Math.round(r.percent), r.tps]), [[null, 130, null], [1, 100, 1000], [2, 48, 500]]);
  // The least threat of all: he takes the last row.
  boss.threat[2] = 100;
  assert.equal(threatRows(w, boss, me, log, 3, "Pull").at(-1)!.unit, 2);
  // Beside the boss he would pull at 110 %.
  me.pos = { x: 4, y: 0 };
  assert.equal(Math.round(threatRows(w, boss, me, log, 3, "Pull")[0]!.percent), 110);
  // Fade: less for a time, and shown so.
  boss.threatTemp = []; boss.threatTemp[3] = -500;
  const faded = threatRows(w, boss, me, log, 9, "Pull").find((r) => r.unit === 3)!;
  assert.deepEqual([faded.faded, Math.round(faded.percent)], [true, 8]);
  // A friend as the target: whom that one attacks.
  me.target = 1; tank.target = 0;
  assert.equal(threatMob(w, me, undefined), boss);
  boss.alive = false;
  assert.equal(threatMob(w, me, undefined), undefined);
});

test("the settings stay in the browser; a broken store is as none", () => {
  const kept = new Map<string, string>(), store = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };
  const mods = new ModStore(store);
  assert.equal(mods.settings.timers, true);
  mods.set({ threatRows: 5 }); mods.move("threat", { x: 10, y: 5 }); mods.move("threat", { x: 1, y: 1 });
  mods.turn("a/bars/x", false, true); mods.turn("b/bars/x", true, false);
  const again = new ModStore(store);
  assert.deepEqual([again.settings.threatRows, again.moved("threat"), again.isOn("a/bars/x", true), again.isOn("b/bars/x", false)], [5, { x: 11, y: 6 }, false, true]);
  // As it usually stands it is not kept.
  again.turn("b/bars/x", false, false); again.usual("a"); again.back(["threat"]);
  assert.deepEqual([again.isOn("a/bars/x", true), again.moved("threat"), (JSON.parse(kept.get(MOD_KEY)!) as { on: object }).on], [true, { x: 0, y: 0 }, {}]);
  for (const broken of ["{", "3", JSON.stringify({ timers: "no", on: null, threatRows: 4 })]) { kept.set(MOD_KEY, broken); assert.equal(new ModStore(store).settings.timers, true); assert.equal(new ModStore(store).isOn("a", true), true); }
});
