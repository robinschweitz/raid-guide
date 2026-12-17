// tools/uwu-dps.ts (17 Dec 2026): one log player's fight from its answer: damage to the boss with absorbs, crits from the row's
// critical field, casts (a success, or a start for a spell the log gives no success for), its debuff's uptime on the boss and idle time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fightOfAnswer } from "../tools/uwu-dps.ts";
import type { Casts } from "../tools/uwu-rotations.ts";

test("uwu-dps: a log player's casts, hits, crits, debuff uptime and idle time on the boss", () => {
  const boss = "Deathbringer Saurfang", me = "Vicinia", g = "0xF1500093B5000049";
  const answer: Casts = {
    RDURATION: "10", SPELLS: {},
    DATA: {
      // Fireball: two starts (no success logged), a non-crit 6000 with 500 absorbed and a crit 12000.
      "42833": [[0, "SPELL_CAST_START", me, "nil", "0x0", "0x4"], [2000, "SPELL_CAST_START", me, "nil", "0x0", "0x4"],
        [1900, "SPELL_DAMAGE", me, boss, g, "0x4,6000,0,4,0,0,500,nil,nil,nil"], [3900, "SPELL_DAMAGE", me, boss, g, "0x4,12000,0,4,0,0,0,1,nil,nil"]],
      // Living Bomb: an instant success at 4 s, its DoT up from 4 s to 8 s on the boss.
      "55360": [[4000, "SPELL_CAST_SUCCESS", me, "nil", "0x0", "0x4"], [4000, "SPELL_AURA_APPLIED", me, boss, g, "0x4,DEBUFF"],
        [8000, "SPELL_AURA_REMOVED", me, boss, g, "0x4,DEBUFF"]],
    },
  } as Casts;
  const f = fightOfAnswer("mage:ranged", "10N", me, 10, answer);
  assert.equal(f.bossDamage, 18500);
  assert.deepEqual(f.spells.get(42833), { casts: 2, hits: 2, crits: 1, misses: 0, dmg: 18500, nonCrit: 6500, crit: 12000, ticks: 0 });
  assert.equal(f.spells.get(55360)!.casts, 1);
  assert.equal(f.debuffs.get(55360), 4000);
  // Busy 0–3 s and 2–5 s (starts), 4–5.5 s (the instant); idle 5.5–10 s.
  assert.equal(f.idleMs, 4500);
});
