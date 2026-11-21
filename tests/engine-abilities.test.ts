import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, addUnit, run } from "../src/engine/world.ts";
import { abilities, useAbility, DK } from "../src/engine/abilities.ts";
import { spawnMarrowgar } from "../src/engine/bosses/marrowgar/script.ts";
import { victim } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";

function fight() {
  const w = createWorld({ seed: 1, difficulty: "10n" });
  w.boss = "marrowgar";
  const boss = spawnMarrowgar(w, { x: 0, y: 0 });
  const dk = addUnit(w, { kind: "player", name: "Valdris", role: "tank", cls: "deathknight", pos: { x: 20, y: 0 }, maxHp: 60000 });
  dk.target = boss.id;
  return { w, boss, dk };
}

test("the global cooldown is 1.5 s; a second ability inside it is refused", () => {
  const { w, dk } = fight();
  assert.equal(useAbility(w, dk, "plagueStrike"), "ok");
  assert.equal(useAbility(w, dk, "icyTouch"), "gcd");
  run(w, 1500, [abilities]);
  assert.equal(useAbility(w, dk, "icyTouch"), "ok");
});

test("runes: two of each kind, each back 10 s after use; abilities that need a spent kind are refused", () => {
  const { w, dk } = fight();
  assert.equal(useAbility(w, dk, "heartStrike"), "ok"); // blood
  run(w, 1500, [abilities]);
  assert.equal(useAbility(w, dk, "heartStrike"), "ok"); // the second blood rune
  run(w, 1500, [abilities]);
  assert.equal(useAbility(w, dk, "heartStrike"), "runes");
  run(w, 7000, [abilities]);
  assert.equal(useAbility(w, dk, "heartStrike"), "ok");
});

test("Dark Command takes him (threat to the top, his target at once) and has an 8 s cooldown", () => {
  const { w, boss, dk } = fight();
  const other = addUnit(w, { kind: "player", name: "Durgur", role: "tank", cls: "paladin", pos: { x: 21, y: 0 }, maxHp: 60000 });
  boss.threat[other.id] = 50000;
  assert.equal(useAbility(w, dk, "darkCommand"), "ok");
  assert.equal(victim(w, boss), dk.id);
  run(w, 1500, [abilities]);
  assert.equal(useAbility(w, dk, "darkCommand"), "cooldown");
});

test("out of range: melee strikes need melee range, Icy Touch 20 yd plus the hitboxes", () => {
  const { w, dk } = fight();
  dk.pos = { x: 40, y: 0 };
  assert.equal(useAbility(w, dk, "heartStrike"), "range");
  assert.equal(useAbility(w, dk, "icyTouch"), "ok"); // 40 yd centre to centre ≤ 20 + 20.25 + 1.5
});

test("strikes damage the boss and add threat; runic power builds and Rune Strike spends it", () => {
  const { w, boss, dk } = fight();
  useAbility(w, dk, "plagueStrike");
  run(w, 1500, [abilities]);
  useAbility(w, dk, "icyTouch");
  run(w, 1500, [abilities]);
  assert.ok(eventsOf(w.events, "damage").filter((e) => e.unit === boss.id && e.source === dk.id).length >= 2);
  assert.ok((boss.threat[dk.id] ?? 0) > 0);
  assert.ok(DK.state(dk).rp >= 20);
  assert.equal(useAbility(w, dk, "runeStrike"), "ok");
});
