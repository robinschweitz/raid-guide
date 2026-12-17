// tools/uwu-tanks.ts's report (17 Dec 2026): a tank's time holding the boss, its damage and healing meanwhile, and its deepest dip,
// on a fight made up here (the logs' and the engine's fights reduce to the same shape).
import { test } from "node:test";
import assert from "node:assert/strict";
import { report, type Fight } from "../tools/uwu-tanks.ts";

function fight(): Fight {
  const swings: Fight["swings"] = [];
  // He swings every second: at A from 1 to 20 s (every fourth avoided), then at B from 21 to 40 s.
  for (let t = 1000; t <= 40000; t += 1000) {
    const avoided = t <= 20000 && (t / 1000) % 4 === 0;
    swings.push({ t, unit: t <= 20000 ? "A" : "B", amount: avoided ? 0 : 10000, absorbed: 0, blocked: false, avoided, ...(avoided ? { how: "parry" } : {}) });
  }
  const damage = swings.filter((s) => !s.avoided).map((s) => ({ t: s.t, unit: s.unit, amount: s.amount, absorbed: 0 }));
  // A is healed 5000 half a second after each landed hit, and topped up (an overheal) at 10.5 s and 20.5 s; B gets nothing.
  const heals: Fight["heals"] = damage.filter((d) => d.unit === "A").map((d) => ({ t: d.t + 500, unit: "A", source: "H", amount: 5000, overheal: 0 }));
  heals.push({ t: 10500, unit: "A", source: "H", amount: 1000, overheal: 4000 }, { t: 20500, unit: "A", source: "H", amount: 1000, overheal: 4000 });
  return {
    label: "made up", seconds: 40,
    players: [{ name: "A", cls: "paladin", healed: 0, bossDamage: 0 }, { name: "B", cls: "warrior", healed: 0, bossDamage: 0 }, { name: "H", cls: "priest", healed: 80000, bossDamage: 0 }],
    swings, damage, heals, cooldowns: [{ unit: "A", spell: 498, from: 5000, to: 9000 }], marks: [{ t: 30000, unit: "H" }],
  };
}

test("uwu-tanks report: held time, his melee, the healing while holding, the deepest dip and the cooldowns' uptime", () => {
  const text = report(fight());
  // A held him from 1 s (the first gap starts at the first swing) to 20 s: 19 s; B from 20 to 40 s: 20 s.
  assert.match(text, /tank paladin: held 19 s; his melee 7\.89k\/s .*15 of 20 landed \(5 avoided: miss 0 dodge 0 parry 5; 0 blocked\), mean 10000/);
  assert.match(text, /tank warrior: held 20 s; his melee 10\.00k\/s/);
  // Healed while holding: 15 heals of 5000 and the top-up at 10.5 s in 19 s. A loses 5000 net a landed hit until the overheal at
  // 10.5 s: 8 landed hits by 10 s, the last one's 10000 before its heal → 45000.
  assert.match(text, /tank paladin:[^\n]*\n {4}healed by 4\.00\n {4}lacked at most 45\.00k/);
  // B is never healed: 20 hits.
  assert.match(text, /lacked at most 200\.00k/);
  assert.match(text, /Divine Protection ×1 10%/);
  assert.match(text, /marks at 30 s/);
  assert.match(text, /healers priest 2\.00k/);
});
