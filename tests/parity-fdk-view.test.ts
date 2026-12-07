// S12b's view of tests/fixtures/spells/parityfdk.json: what the exact tests rely on, checked once; and `.damage`'s filter on its own
// (Fable, 6 Dec 2026: the filter has its own test, so it cannot drop a real swing).
import { test } from "node:test";
import assert from "node:assert/strict";
import { FDK_VIEW as v, countPctFromMaxHealth, damageCommandLogs } from "./parity-fdk-view.ts";

const ME = "0x000000000000006d", N = "0xf130007992000123";
const swing = (hitInfo: number, damage: number, target = N) => ({ opcode: "SMSG_ATTACKERSTATEUPDATE", d: { hitInfo, attacker: ME, target, damage, overkill: 0 } });

test("`.damage`'s filter: only the HITINFO_AFFECTS_VICTIM log with CountPctFromMaxHealth(pct), after its command; a real swing is kept", () => {
  const max = 10_000_000, pct = 30, amount = countPctFromMaxHealth(max, pct);
  assert.equal(amount, 3_000_000);
  // 0: a real main-hand normal hit, hitInfo 0x2 too (only the amount tells them apart); 1: a real off-hand hit; 2: `.damage`'s log;
  // 3: a real hit of the same hit info after it; 4: a log of the same amount at another unit.
  const packets = [swing(0x2, 9000), swing(0x6, amount), swing(0x2, amount), swing(0x2, 9100), swing(0x2, amount, "0xf130007992000999")];
  const serverAt = [990, 1000, 1100, 1200, 1300];
  assert.deepEqual(damageCommandLogs(packets, serverAt, ME, [{ serverAt: 1000, pct, unit: N }], () => max), [2]);
  // A main-hand hit of exactly that amount before the command is not the command's.
  assert.deepEqual(damageCommandLogs([swing(0x2, amount), ...packets], [800, ...serverAt], ME, [{ serverAt: 1000, pct, unit: N }], () => max), [3]);
  // No log within the window: an error, never a silent pass.
  assert.throws(() => damageCommandLogs(packets.slice(0, 2), serverAt.slice(0, 2), ME, [{ serverAt: 1000, pct, unit: N }], () => max), /no melee log/);
  // The unit's maximum unknown: an error too.
  assert.throws(() => damageCommandLogs(packets, serverAt, ME, [{ serverAt: 1000, pct, unit: N }], () => undefined), /no melee log/);
});

test("every melee log of Parityfdk has a hand; `.damage`'s own logs are dropped, one per recorded command", () => {
  assert.equal(v.dropped.length, v.capture.damages.length);
  assert.ok(v.capture.damages.length >= 2, `${v.capture.damages.length} .damage commands`);
  assert.ok(v.swings(0).length >= 400 && v.swings(1).length >= 400, `${v.swings(0).length} / ${v.swings(1).length}`);
  for (const s of v.swings(1)) assert.equal(s.d.hitInfo & 0x4, 0x4);
  for (const s of v.swings(0)) assert.equal(s.d.hitInfo & 0x4, 0);
  const dropped = new Set(v.dropped);
  for (const i of dropped) assert.equal((v.capture.packets[i]!.d as { hitInfo: number }).hitInfo, 0x2);
});

test("the segments cover the packets they name, in order; execute has both phases", () => {
  assert.deepEqual(v.capture.fdkSegments.map((s) => s.kind), ["rotation", "foreign", "execute", "execute"]);
  assert.deepEqual(v.capture.fdkSegments.filter((s) => s.kind === "execute").map((s) => s.phase), ["above", "below"]);
  for (const s of v.capture.fdkSegments) assert.ok(s.from < s.to, s.kind);
});

test("the player's values: each update's own fields; the enchants are the worn runeforges", () => {
  // The capture has no login: the first values block holds only what changed then. Each comparison of (r) uses an update's own fields.
  const updates = v.valueUpdates();
  assert.ok(updates.length >= 20, `${updates.length} updates`);
  for (const k of ["strength", "attackPower", "damage", "offhandDamage"] as const) assert.ok(updates.some((u) => u.own[k] !== undefined), k);
  assert.deepEqual(v.capture.enchants, { mainHand: 3370, offHand: 3368 });
});

test("the warm-up: the first 30 s of each run hold an aura held before the capture (the first strength update differs), after them none", () => {
  // The run's first update of strength: the server's value is higher than the view's auras then give (an aura held before the capture).
  const first = v.valueUpdates().find((u) => u.own.strength !== undefined)!;
  assert.ok(!v.knownAt(first.i));
  assert.notEqual(first.own.strength, v.dkAt(first.i).sheet!.stats[0]);
  for (const run of [0, 1, 2]) {
    const i = v.capture.packets.findIndex((p) => (p.run ?? 0) === run);
    assert.ok(!v.knownAt(i), `run ${run}`);
  }
  assert.ok(v.knownAt(v.capture.packets.length - 1));
});

test("the auras from their cause: a new one from its go, Advantage from its cause's go, Indomitable's stack after the off-hand strike, an ended one gone", () => {
  const spells = (i: number) => v.aurasAt(v.player, i).map((a) => `${a.spell}${a.stacks ? `x${a.stacks}` : ""}`);
  // 3071 Unholy Strength's go, 3076 the values with its strength, 3077 its aura update.
  assert.ok(spells(3076).includes("53365"));
  assert.equal(v.dkAt(3076).sheet!.stats[0], 2604);
  // 6217 Obliterate spends the last runes: Advantage (cast phase) from the go on, before its damage log 6218; Indomitable's third
  // stack (hit phase, after Threat of Thassarian) after the off-hand strike 6222, its update 6225.
  assert.ok(spells(6218).includes("70657"));
  assert.ok(spells(6222).includes("71227x2") && !spells(6222).includes("71227x3"));
  assert.ok(spells(6224).includes("71227x3"));
  // 5352–5360: Indomitable's three stacks ended, the proc's new one comes after the off-hand strike 5357.
  assert.ok(!spells(5357).some((x) => x.startsWith("71227")));
  assert.ok(spells(5358).includes("71227"));
});

test("the units: positions and roles, C outside Howling Blast's 10 yd of A", () => {
  const a = v.positionOf("A"), b = v.positionOf("B"), c = v.positionOf("C");
  assert.ok(Math.hypot(a[0] - c[0], a[1] - c[1]) > 13);
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 5);
  assert.notEqual(v.guidOfRole("D"), v.guidOfRole("A"));
  assert.ok(v.guidOfRole("N"));
});
