// When AzerothCore reselects a creature's victim (combat.ts): on its own 1 s timer (ThreatManager::Update TM l.235–246,
// THREAT_UPDATE_INTERVAL TM.h l.94), at a taunt's apply and removal (TauntUpdate l.534–560 from HandleModTaunt SAE
// l.3604–3615), when its victim dies (RemoveMeFromThreatLists l.806–813 → ClearThreat l.584–590) and at an ask with no victim
// (GetCurrentVictim l.248–254). The rule itself (110 %, 130 %) is engine-victim-switch.test.ts's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { THREAT_UPDATE_INTERVAL, addThreat, expireAuras, kill, removeAura, taunt, threatUpdate, victim } from "../src/engine/combat.ts";
import { auraHooks } from "../src/engine/spells/hooks.ts";
import type { World } from "../src/engine/types.ts";

function list() {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const boss = addUnit(w, { kind: "boss", name: "Boss", level: 83, pos: { x: 0, y: 0 }, combatReach: 20.25, maxHp: 1e6 });
  const tank = addUnit(w, { kind: "player", name: "Tank", role: "tank", pos: { x: 5, y: 0 }, maxHp: 100 });
  const melee = addUnit(w, { kind: "player", name: "Melee", pos: { x: -5, y: 0 }, maxHp: 100 });
  return { w, boss, tank, melee };
}

/** One step of world time with the creature's ThreatManager::Update, as scenario.ts's threatUpdates runs it. */
const tick = (w: World, unit: Parameters<typeof threatUpdate>[1]): void => { w.time += w.step; threatUpdate(w, unit); };

test("the timer runs only while the list holds someone, from 1000 ms; it reselects when at most the step is left (TM l.216, l.237–245)", () => {
  const { w, boss, tank, melee } = list();
  for (let i = 0; i < 40; i++) tick(w, boss);
  assert.equal(boss.threatTimer, undefined, "an empty list: the timer does not run");
  addThreat(boss, tank, 1000);
  addThreat(boss, melee, 10);
  assert.equal(victim(w, boss), tank.id, "the first ask with no victim selects (GetCurrentVictim l.250–251)");
  boss.threat[melee.id] = 2000;
  assert.equal(victim(w, boss), tank.id, "an ask keeps the victim that is still there");
  for (let i = 0; i < 19; i++) tick(w, boss);
  assert.equal(boss.threatVictim, tank.id, "950 ms: not yet");
  assert.equal(boss.threatTimer, 50);
  tick(w, boss);
  assert.equal(boss.threatVictim, melee.id, "the 20th update: UpdateVictim (l.239–241)");
  assert.equal(boss.threatTimer, THREAT_UPDATE_INTERVAL, "back at 1000 ms (l.242)");
  boss.threat[tank.id] = 3000;
  for (let i = 0; i < 19; i++) tick(w, boss);
  assert.equal(victim(w, boss), melee.id);
  tick(w, boss);
  assert.equal(victim(w, boss), tank.id, "every 1000 ms");
});

test("the victim's death reselects at once and leaves the timer running (ClearThreat TM l.584–590)", () => {
  const { w, boss, tank, melee } = list();
  addThreat(boss, tank, 1000);
  addThreat(boss, melee, 10);
  victim(w, boss);
  for (let i = 0; i < 5; i++) tick(w, boss);
  kill(w, tank);
  assert.equal(boss.threatVictim, melee.id, "without an ask");
  assert.equal(boss.threatTimer, THREAT_UPDATE_INTERVAL - 5 * w.step);
});

test("a runner taunt's apply and removal reselect at once and start the timer again (TauntUpdate l.557–559)", () => {
  const { w, boss, tank, melee } = list();
  addThreat(boss, tank, 5000);
  addThreat(boss, melee, 1000);
  victim(w, boss);
  for (let i = 0; i < 7; i++) tick(w, boss);
  const aura = { spell: 56222, until: w.time + 3000, source: melee.id, since: w.time };
  boss.auras.push(aura);
  auraHooks.changed(w, boss, aura, true, w.time);
  assert.equal(boss.threatVictim, melee.id, "the taunter at once");
  assert.equal(boss.threatTimer, THREAT_UPDATE_INTERVAL);
  for (let i = 0; i < 3; i++) tick(w, boss);
  w.time = aura.until;
  expireAuras(w);
  assert.equal(boss.threatVictim, tank.id, "its removal: the tank at 500 % within melee range takes it back at once");
  assert.equal(boss.threatTimer, THREAT_UPDATE_INTERVAL);
});

test("a module's taunt starts the timer again, and its aura's removal is a TauntUpdate", () => {
  const { w, boss, tank, melee } = list();
  addThreat(boss, tank, 1000);
  victim(w, boss);
  for (let i = 0; i < 7; i++) tick(w, boss);
  assert.ok(taunt(w, melee, boss, 355));
  assert.equal(boss.threatTimer, THREAT_UPDATE_INTERVAL);
  boss.threat[tank.id] = 5000;
  for (let i = 0; i < 3; i++) tick(w, boss);
  assert.equal(boss.threatVictim, melee.id);
  removeAura(w, boss, 355);
  assert.equal(boss.threatVictim, tank.id);
  assert.equal(boss.threatTimer, THREAT_UPDATE_INTERVAL);
});
