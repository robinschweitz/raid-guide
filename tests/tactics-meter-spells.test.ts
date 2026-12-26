// S1d Task 3: a player's damage by spell (tactics/meter.ts meterSpellRows) and the spells the page loads (pageSpells.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { meterRows, meterSpellRows } from "../src/tactics/meter.ts";
import { pageSpells } from "../src/tactics/pageSpells.ts";
import { simulate, type FrameUnit, type Recording } from "../src/engine/recording.ts";
import type { StreamEvent } from "../src/engine/stream.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const D = 0, M = 1, P = 2;
const unit = (id: number, kind: string, name: string, cls?: string): FrameUnit =>
  ({ id, kind, name, slot: null, cls, x: 0, y: 0, facing: 0, hp: 1, maxHp: 1, alive: true, auras: [], auraEnds: [] }) as FrameUnit;
const recording = (events: StreamEvent[]): Recording => ({
  boss: "dummy", difficulty: "10n", seconds: 60, events,
  summary: { over: null, bossOff: 0, deaths: [], stages: [], bossHp: 100, engaged: 0, checks: [] },
  frames: [{ t: 0, stage: null, bossFrame: 0, focus: 0, orders: {}, marks: [], units: [unit(D, "boss", "Dummy"), unit(M, "player", "Mage", "mage"), unit(P, "player", "Priest", "priest")] }],
});

const events: StreamEvent[] = [
  { t: 1000, e: "spell", unit: M, spell: 42833, target: D },
  { t: 1800, e: "damage", source: M, unit: D, spell: 42833, amount: 10000 },
  { t: 2000, e: "spell", unit: M, spell: 42833, target: D },
  { t: 2800, e: "miss", source: M, unit: D, spell: 42833 },
  { t: 3000, e: "spell", unit: M, spell: 42833, target: D },
  { t: 3800, e: "damage", source: M, unit: D, spell: 42833, amount: 20000, crit: true, resisted: 700 },
  { t: 4200, e: "spell", unit: M, spell: 12654, target: D },
  { t: 6200, e: "damage", source: M, unit: D, spell: 12654, amount: 800, tick: true },
  { t: 8000, e: "spell", unit: M, spell: 55360, target: D },
  { t: 8200, e: "damage", source: M, unit: D, spell: 12654, amount: 800, tick: true },
  { t: 11000, e: "damage", source: M, unit: D, spell: 55360, amount: 1500, tick: true },
  { t: 14000, e: "damage", source: M, unit: D, spell: 55360, amount: 1600, tick: true, crit: true },
  { t: 20000, e: "spell", unit: M, spell: 55362, target: D },
  { t: 20000, e: "damage", source: M, unit: D, spell: 55362, amount: 4000 },
  { t: 21000, e: "spell", unit: M, spell: 42891, target: D },
  { t: 22000, e: "damage", source: M, unit: D, spell: 42891, amount: 15000 },
  { t: 25000, e: "damage", source: M, unit: D, spell: 42891, amount: 500, tick: true },
  { t: 30000, e: "spell", unit: M, spell: 12051, target: M },
  { t: 31000, e: "damage", source: M, unit: P, spell: 42833, amount: 999 },
  { t: 50000, e: "damage", source: M, unit: D, spell: 42833, amount: 7777 },
];

test("damage by spell: direct and periodic lines apart; casts and misses on the direct line, else the periodic one", () => {
  const rows = meterSpellRows(recording(events), 40000, M);
  const line = (key: string) => rows.find((r) => r.key === key);
  assert.deepEqual(rows.map((r) => r.key), ["42833:hit", "42891:hit", "55362:hit", "55360:tick", "12654:tick", "42891:tick"]);
  assert.deepEqual(line("42833:hit"), { key: "42833:hit", spell: 42833, periodic: false, total: 30000, share: 30000 / 54200, casts: 3, hits: 1, crits: 1, misses: 1, resisted: 700 });
  assert.deepEqual([line("12654:tick")!.casts, line("12654:tick")!.hits, line("12654:tick")!.total], [1, 2, 1600]);
  assert.deepEqual([line("55360:tick")!.casts, line("55360:tick")!.hits, line("55360:tick")!.crits], [1, 1, 1], "Living Bomb's ticks carry its casts");
  assert.deepEqual([line("55362:hit")!.casts, line("55362:hit")!.hits], [1, 1], "the explosion is its own line");
  assert.deepEqual([line("42891:hit")!.casts, line("42891:tick")!.casts, line("42891:tick")!.hits], [1, 0, 1], "Pyroblast's casts on its direct line");
  assert.equal(rows.some((r) => r.spell === 12051), false, "Evocation dealt no damage");
  assert.ok(Math.abs(rows.reduce((a, r) => a + r.share, 0) - 1) < 1e-9);
  assert.deepEqual(meterSpellRows(recording(events), 0, M), []);
});

test("a spell that only missed has a line with its casts and misses", () => {
  const rows = meterSpellRows(recording([
    { t: 1000, e: "spell", unit: M, spell: 42873, target: D },
    { t: 1000, e: "miss", source: M, unit: D, spell: 42873 },
  ]), 5000, M);
  assert.deepEqual(rows.map((r) => [r.key, r.casts, r.misses, r.total]), [["42873:hit", 1, 1, 0]]);
});

test("in a dummy run the lines add up to the player's damage, with Ignite and Living Bomb's ticks and explosion apart", () => {
  const book = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
  const r = simulate({ profile: "azerothcore", playbook: book, seed: 1, start: "pull", difficulty: "10n", seconds: 120, every: 1000 });
  const mage = r.frames[0]!.units.find((u) => u.cls === "mage")!;
  const end = r.seconds * 1000;
  const rows = meterSpellRows(r, end, mage.id);
  assert.equal(rows.reduce((a, x) => a + x.total, 0), meterRows(r, "done", end).find((x) => x.id === mage.id)!.total);
  for (const key of ["42833:hit", "12654:tick", "55360:tick", "55362:hit"]) assert.ok(rows.some((x) => x.key === key), key);
});

test("the page loads every spell a player's damage or miss names, in the dummy's and Marrowgar's runs", () => {
  const dummyBook = { ...(JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook), raid: DEFAULT_RAID.map((m) => ({ ...m })) };
  const golden = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
  for (const [boss, playbook] of [["dummy", dummyBook], ["marrowgar", golden]] as const) {
    const r = simulate({ profile: "azerothcore", playbook, seed: 1, start: "pull", difficulty: "10n", seconds: 120, every: 5000 });
    const players = new Set(r.frames[0]!.units.filter((u) => u.kind === "player").map((u) => u.id));
    const loaded = new Set(pageSpells(bossOf(boss)));
    const named = new Set(r.events.flatMap((e) => ((e.e === "damage" || e.e === "miss") && players.has(e.source) && e.spell !== 0 ? [e.spell] : [])));
    assert.deepEqual([...named].filter((id) => !loaded.has(id)), [], boss);
  }
});
