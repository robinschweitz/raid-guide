// AzerothCore's victim switch (ThreatManager::ReselectVictim, ThreatManager.cpp l.640–694): the creature keeps its victim until
// another unit passes 110 % of its threat within melee range, or 130 % at any range; a taunt's reference precedes every other
// while its aura lasts (CompareReferencesLT l.706–714, TauntUpdate l.534–560). combat.ts reselectVictim (UpdateVictim) for the
// rule; when it runs (the 1 s timer, the taunts, a victim's death, an ask with none) is engine-threat-timer.test.ts's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, addUnit } from "../src/engine/world.ts";
import { addThreat, kill, reselectVictim, taunt, victim } from "../src/engine/combat.ts";

/** A boss with the reach of Marrowgar's (20.25), a tank beside him, a melee and a ranged player (40 yd off). */
function list() {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const boss = addUnit(w, { kind: "boss", name: "Boss", level: 83, pos: { x: 0, y: 0 }, combatReach: 20.25, maxHp: 1e6 });
  const tank = addUnit(w, { kind: "player", name: "Tank", role: "tank", pos: { x: 5, y: 0 }, maxHp: 100 });
  const melee = addUnit(w, { kind: "player", name: "Melee", pos: { x: -5, y: 0 }, maxHp: 100 });
  const ranged = addUnit(w, { kind: "player", name: "Ranged", pos: { x: 60, y: 0 }, maxHp: 100 });
  addThreat(boss, tank, 1000);
  addThreat(boss, melee, 10);
  addThreat(boss, ranged, 10);
  assert.equal(victim(w, boss), tank.id, "the first selection takes the highest (TM l.662–663)");
  return { w, boss, tank, melee, ranged };
}

test("the victim stays until another passes 110 % (TM l.665–666); a melee unit past it takes it (l.671–672)", () => {
  const { w, boss, tank, melee } = list();
  boss.threat[melee.id] = 1100;
  assert.equal(reselectVictim(w, boss), tank.id, "at 110 % exactly: not past it");
  boss.threat[melee.id] = 1101;
  assert.equal(reselectVictim(w, boss), melee.id);
  assert.equal(boss.threatVictim, melee.id);
  // Now the tank needs 110 % of the melee's threat to take it back.
  boss.threat[tank.id] = 1200;
  assert.equal(reselectVictim(w, boss), melee.id);
  boss.threat[tank.id] = 1212;
  assert.equal(reselectVictim(w, boss), tank.id);
});

test("a ranged unit takes it only past 130 % (TM l.668–669)", () => {
  const { w, boss, tank, ranged } = list();
  boss.threat[ranged.id] = 1250;
  assert.equal(reselectVictim(w, boss), tank.id, "125 % out of melee range");
  boss.threat[ranged.id] = 1300;
  assert.equal(reselectVictim(w, boss), tank.id, "130 % exactly");
  boss.threat[ranged.id] = 1301;
  assert.equal(reselectVictim(w, boss), ranged.id);
});

test("below a ranged highest between 110 and 130 %, the first melee unit past 110 % takes it (the walk, TM l.674–690)", () => {
  const { w, boss, tank, melee, ranged } = list();
  boss.threat[ranged.id] = 1250;
  boss.threat[melee.id] = 1050;
  assert.equal(reselectVictim(w, boss), tank.id, "the melee unit at 105 %: the old victim stays (l.682–683)");
  boss.threat[melee.id] = 1150;
  assert.equal(reselectVictim(w, boss), melee.id, "the melee unit at 115 % (l.685–686)");
});

test("a victim that dies or leaves the list: the highest at once (TM l.652–654)", () => {
  const { w, boss, tank, melee, ranged } = list();
  boss.threat[melee.id] = 500;
  boss.threat[ranged.id] = 900;
  kill(w, tank);
  assert.equal(victim(w, boss), ranged.id, "the highest, whatever its range");
  delete boss.threat[ranged.id];
  assert.equal(victim(w, boss), melee.id);
  delete boss.threat[melee.id];
  assert.equal(victim(w, boss), null);
  assert.equal(boss.threatVictim, undefined);
});

test("a runner taunt precedes every threat while its aura lasts; at its end the equal threat keeps the taunter (TM l.711–712, l.514–532)", () => {
  const { w, boss, tank, melee } = list();
  // Dark Command 56222's aura from the melee unit (a runner aura: `since`), after its EffectTaunt matched the highest.
  boss.threat[melee.id] = 1000;
  boss.auras.push({ spell: 56222, until: 3000, source: melee.id, since: 0 });
  boss.threat[tank.id] = 5000;
  assert.equal(reselectVictim(w, boss), melee.id, "far below the tank's threat, the taunter holds it");
  boss.auras.length = 0;
  assert.equal(reselectVictim(w, boss), tank.id, "the aura gone, the tank at 500 % within melee range takes it");
  boss.threat[melee.id] = 5000;
  boss.auras.push({ spell: 56222, until: 3000, source: melee.id, since: 0 });
  assert.equal(reselectVictim(w, boss), melee.id);
  boss.auras.length = 0;
  boss.threat[tank.id] = 5100;
  assert.equal(reselectVictim(w, boss), melee.id, "the tank marginally ahead does not take it back");
});

test("of two runner taunts the later one's caster leads (TauntUpdate l.538–542)", () => {
  const { w, boss, tank, melee } = list();
  boss.auras.push({ spell: 56222, until: 3000, source: melee.id, since: 0 });
  assert.equal(reselectVictim(w, boss), melee.id);
  boss.auras.push({ spell: 56222, until: 3000, source: tank.id, since: 0 });
  assert.equal(reselectVictim(w, boss), tank.id);
  kill(w, tank);
  assert.equal(reselectVictim(w, boss), melee.id, "the earlier taunter's state still precedes the threat");
});

test("a boss module's taunt (combat.ts taunt) takes the victim at once, and the next selection starts from it", () => {
  const { w, boss, tank, melee } = list();
  assert.ok(taunt(w, melee, boss, 355));
  assert.equal(boss.threatVictim, melee.id);
  assert.equal(reselectVictim(w, boss), melee.id, "top + 1: the tank is not past 110 %");
  boss.threat[tank.id] = 1102;
  assert.equal(reselectVictim(w, boss), tank.id);
});
