import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import { simulate } from "../src/engine/recording.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { fightSeconds, meterParts, meterRows, meterSpells } from "../src/tactics/meter.ts";
import { AUTO_ATTACK } from "../src/engine/spells/melee.ts";

const book = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
const r = simulate({ profile: "azerothcore", playbook: book, seed: 7, start: "pull", difficulty: "10n", seconds: 120, every: 1000 });
const end = r.seconds * 1000;
const players = new Set(r.frames[0]!.units.filter((u) => u.kind === "player").map((u) => u.id));

test("damage done: every player once, the sums of their hits on non-players, largest first, shares adding to 1", () => {
  const rows = meterRows(r, "done", end);
  assert.equal(rows.length, players.size);
  for (const row of rows) {
    const sum = eventsOf(r.events, "damage").filter((e) => e.source === row.id && !players.has(e.unit)).reduce((a, e) => a + e.amount, 0);
    assert.equal(row.total, sum, row.name);
    assert.ok(Math.abs(row.perSecond - row.total / fightSeconds(r, end)) < 1e-9);
  }
  assert.ok(rows.every((row, i) => i === 0 || rows[i - 1]!.total >= row.total));
  assert.ok(Math.abs(rows.reduce((a, row) => a + row.share, 0) - 1) < 1e-9);
});

test("up to a moment counts only what happened by then", () => {
  const half = meterRows(r, "taken", r.summary.engaged! + 30000);
  const full = meterRows(r, "taken", end);
  assert.ok(half.reduce((a, x) => a + x.total, 0) < full.reduce((a, x) => a + x.total, 0));
  assert.equal(meterRows(r, "done", 0).reduce((a, x) => a + x.total, 0), 0);
});

test("a breakdown adds up to the player's total: damage by target kind, healing by whom, taken by source kind and spell", () => {
  for (const mode of ["done", "healing", "taken"] as const) {
    for (const row of meterRows(r, mode, end)) {
      const parts = meterParts(r, mode, end, row.id);
      assert.equal(parts.reduce((a, p) => a + p.total, 0), row.total, `${mode} ${row.name}`);
    }
  }
  const tank = r.frames[0]!.units.find((u) => u.slot === "mt")!;
  const parts = meterParts(r, "taken", end, tank.id);
  assert.ok(parts.some((p) => p.kind === "boss" && p.spell === AUTO_ATTACK), "his melee (Auto Attack 6603, melee.ts creatureSwing)");
  assert.ok(meterSpells(r).includes(72380), "Blood Nova's damage is named");
});
