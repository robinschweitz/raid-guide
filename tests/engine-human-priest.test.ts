// S7c2 Task 3: the human's Discipline Priest (scenario controlled "healers", class priest: Stalorent) casts through the runner on her
// presses; nothing decides for her (no rotation, no priest rule: S7c1's priestRules skip a controlled unit). Her presses go through the
// client's target choice (clientInput.ts: S3c2, S6c2, S7c2 Task 1) and AzerothCore's spell queue.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, inWorld } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { casterView } from "../src/engine/spells/view.ts";
import { clientClearTarget, clientPress, clientSpellTargetUnit, clientStopTargeting, clientTargetUnit } from "../src/engine/clientInput.ts";
import { rangeSpellOf, rangeTargetOf, rangeUnitOf } from "../src/engine/clientTargets.ts";
import { spellRange } from "../src/engine/spellRange.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";

const saurfang = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
const PW_SHIELD = 48066, WEAKENED_SOUL = 6788, PENANCE = 53007, PENANCE_HEAL_TICK = 52985, PENANCE_DAMAGE_TICK = 53000;
const DISPEL_MAGIC = 988, POM = 48113, POM_AURA = 48111, FLASH_HEAL = 48071, BINDING_HEAL = 48120, INNER_FIRE = 48168;
const RAPTURE_MANA = 47755;
/** The A[0] 21 spells: at herself with the boss selected (0x80cbd1). Binding Heal is not one (EXCLUDE_CASTER: Task 1). */
const ALLY_SPELLS = [PW_SHIELD, FLASH_HEAL, 48063, 48068, 48072, 33206, 10060, 552];

function asHealer() {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: saurfang, controlled: "healers", controlledClass: "priest" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  const boss = world.units.find((u) => u.kind === "boss")!;
  const named = (name: string): Unit => inWorld(world).find((u) => u.name === name)!;
  return { world, systems, me, boss, named };
}
/** She stands `d` yd in front of the boss, facing him (`away`: her back to him). */
function before(me: Unit, boss: Unit, d: number, away = false): void {
  me.pos = { x: boss.pos.x + Math.cos(boss.facing) * d, y: boss.pos.y + Math.sin(boss.facing) * d };
  me.facing = Math.atan2(boss.pos.y - me.pos.y, boss.pos.x - me.pos.x) + (away ? Math.PI : 0);
}
function lastIntent(me: Unit) {
  const last = casterState(me)!.requests.at(-1)!;
  assert.equal(last.kind, "cast");
  return (last as Extract<typeof last, { kind: "cast" }>).intent;
}
const failed = (world: World, me: Unit, spell: number) => eventsOf(world.events, "castFailed").filter((e) => e.unit === me.id && e.spell === spell);

test("controlled healers + priest is Stalorent: a runner caster without a rotation; in 40 s of the pull nothing casts for her", () => {
  const { world, systems, me } = asHealer();
  assert.equal(me.name, "Stalorent");
  assert.ok(casterState(me));
  assert.equal(me.ai.rotation, undefined);
  run(world, 40000, systems);
  assert.equal(eventsOf(world.events, "decision").filter((d) => d.unit === me.id).length, 0);
  // Her kit's spells only: a druid's Living Seed blooms by its holder at itself (48503, scripts/casts.ts), which is no cast of hers.
  const kit = new Set(KITS["priest:healer"]);
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.unit === me.id && kit.has(e.spell)).length, 0, "no rotation, no Power Infusion or Pain Suppression rule");
});

test("Inner Fire is held from the build with 32 charges (20 + Improved Inner Fire's 12); her view has mana, no runes", () => {
  const { world, me } = asHealer();
  assert.equal(me.auras.find((a) => a.spell === INNER_FIRE && a.source === me.id)?.charges, 32);
  assert.ok(!me.sheet!.auras.includes(INNER_FIRE), "a runner's sheet leaves the self buff out (CharacterInput.runner)");
  const view = casterView(world, me, me.target, world.time, []);
  assert.ok(view.maxMana > 0 && view.mana > 0);
  assert.equal(view.runes, null);
});

test("the ally spells go at herself with the boss selected (0x80cbd1), at a friend when one is selected", () => {
  const { world, me, boss, named } = asHealer();
  const teresa = named("Teresa");
  me.pos = { x: teresa.pos.x + 5, y: teresa.pos.y };
  for (const spell of ALLY_SPELLS) {
    me.target = boss.id;
    casterState(me)!.requests.length = 0; casterState(me)!.gcd = {};
    assert.equal(clientPress(world, me, { spell }, world.time).sent, true, String(spell));
    assert.equal(lastIntent(me).target, me.id, `${spell} at herself`);
    me.target = teresa.id;
    casterState(me)!.requests.length = 0;
    assert.equal(clientPress(world, me, { spell }, world.time).sent, true, String(spell));
    assert.equal(lastIntent(me).target, teresa.id, `${spell} at Teresa`);
  }
});

test("Prayer of Mending (mask 4, raid: 0x80c7e1, 0x718d70): at the selected member; at herself with the boss selected", () => {
  const { world, me, boss, named } = asHealer();
  const teresa = named("Teresa");
  me.pos = { x: teresa.pos.x + 5, y: teresa.pos.y };
  clientTargetUnit(world, me, teresa.id, world.time);
  assert.equal(clientPress(world, me, { spell: POM }, world.time).sent, true);
  assert.equal(lastIntent(me).target, teresa.id);
  casterState(me)!.requests.length = 0; casterState(me)!.gcd = {};
  me.target = boss.id;
  assert.equal(clientPress(world, me, { spell: POM }, world.time).sent, true);
  assert.equal(lastIntent(me).target, me.id);
});

test("Binding Heal with the boss, herself or nothing selected: targeting mode (EXCLUDE_CASTER 0x80bda9–0x80bdc8, 0x80d7ad); a frame click on Teresa sends it there", () => {
  const { world, systems, me, boss, named } = asHealer();
  const teresa = named("Teresa");
  me.pos = { x: teresa.pos.x + 5, y: teresa.pos.y };
  teresa.hp = Math.trunc(teresa.maxHp / 2);
  me.hp = Math.trunc(me.maxHp / 2);
  for (const select of [() => { me.target = boss.id; }, () => { me.target = me.id; }, () => clientClearTarget(me)]) {
    select();
    casterState(me)!.requests.length = 0;
    assert.deepEqual(clientPress(world, me, { spell: BINDING_HEAL }, world.time), { sent: false, targeting: true });
    assert.equal(casterState(me)!.requests.length, 0);
    // Pressed again while it waits, the client only ends targeting mode (row (m), 0x80da80); Escape's SpellStopTargeting does the same.
    assert.equal(clientStopTargeting(me), true);
  }
  me.target = boss.id;
  assert.deepEqual(clientPress(world, me, { spell: BINDING_HEAL }, world.time), { sent: false, targeting: true });
  // A raid frame's click in targeting mode is SpellTargetUnit (SecureTemplates.lua l.407–408).
  assert.deepEqual(clientSpellTargetUnit(world, me, teresa.id, world.time), { sent: true, attack: false });
  assert.equal(lastIntent(me).target, teresa.id);
  run(world, 1600, systems);
  const heals = eventsOf(world.events, "heal").filter((e) => e.source === me.id && e.spell === BINDING_HEAL);
  assert.deepEqual(heals.map((e) => e.unit).sort((a, b) => a - b), [me.id, teresa.id].sort((a, b) => a - b));
});

test("Penance with the boss selected and in front: the damage channel at the boss, three ticks of 53000 (0x80c7f6: mask 2)", () => {
  const { world, systems, me, boss } = asHealer();
  run(world, 25000, systems);
  before(me, boss, 20);
  clientTargetUnit(world, me, boss.id, world.time);
  assert.equal(clientPress(world, me, { spell: PENANCE }, world.time).sent, true);
  assert.equal(lastIntent(me).target, boss.id);
  const from = world.events.length;
  run(world, 2600, systems);
  const ticks = world.events.slice(from).filter((e) => e.e === "damage" && e.source === me.id && e.spell === PENANCE_DAMAGE_TICK && e.unit === boss.id);
  assert.equal(ticks.length, 3);
});

test("Penance with her back to the boss: sent (the client tests no facing for 53007), refused 'target' with UNIT_NOT_INFRONT", () => {
  const { world, systems, me, boss } = asHealer();
  run(world, 25000, systems);
  before(me, boss, 20, true);
  clientTargetUnit(world, me, boss.id, world.time);
  assert.equal(clientPress(world, me, { spell: PENANCE }, world.time).sent, true);
  run(world, 100, systems);
  assert.deepEqual(failed(world, me, PENANCE).map((e) => [e.reason, e.result]), [["target", "SPELL_FAILED_UNIT_NOT_INFRONT"]]);
});

test("Penance at the boss beyond the hostile range (30 yd, below the friendly 40): OUT_OF_RANGE locally (0x809610, 0x7ff480)", () => {
  const { world, systems, me, boss } = asHealer();
  run(world, 25000, systems);
  before(me, boss, 1);
  const { max } = spellRange(rangeSpellOf(spellInfo(PENANCE), me), rangeUnitOf(me), rangeTargetOf(world, me, boss));
  assert.ok(max < 40, `the hostile maximum ${max}`);
  before(me, boss, max + 1);
  clientTargetUnit(world, me, boss.id, world.time);
  assert.deepEqual(clientPress(world, me, { spell: PENANCE }, world.time), { sent: false, refused: "SPELL_FAILED_OUT_OF_RANGE" });
});

test("Penance with nothing selected: at herself (0x80cbd1, mask 2 fits), the heal channel's three heals of 52985", () => {
  const { world, systems, me } = asHealer();
  me.hp = Math.trunc(me.maxHp / 2);
  clientClearTarget(me);
  assert.equal(clientPress(world, me, { spell: PENANCE }, world.time).sent, true);
  assert.equal(lastIntent(me).target, me.id);
  run(world, 2600, systems);
  assert.equal(eventsOf(world.events, "heal").filter((e) => e.source === me.id && e.unit === me.id && e.spell === PENANCE_HEAL_TICK).length, 3);
});

test("Dispel Magic at the boss: sent at the boss (mask 2), refused 'dispel' (NOTHING_TO_DISPEL: no module aura has a Dispel type)", () => {
  const { world, systems, me, boss } = asHealer();
  run(world, 25000, systems);
  before(me, boss, 20);
  clientTargetUnit(world, me, boss.id, world.time);
  assert.equal(clientPress(world, me, { spell: DISPEL_MAGIC }, world.time).sent, true);
  assert.equal(lastIntent(me).target, boss.id);
  run(world, 100, systems);
  assert.deepEqual(failed(world, me, DISPEL_MAGIC).map((e) => [e.reason, e.result]), [["dispel", undefined]]);
});

test("PW:S at Teresa, again after the GCD: refused 'aura' with TARGET_AURASTATE (her Weakened Soul 6788)", () => {
  const { world, systems, me, named } = asHealer();
  const teresa = named("Teresa");
  me.pos = { x: teresa.pos.x + 5, y: teresa.pos.y };
  clientTargetUnit(world, me, teresa.id, world.time);
  assert.equal(clientPress(world, me, { spell: PW_SHIELD }, world.time).sent, true);
  run(world, 1600, systems);
  assert.ok(teresa.auras.some((a) => a.spell === PW_SHIELD && a.source === me.id));
  assert.ok(teresa.auras.some((a) => a.spell === WEAKENED_SOUL && a.source === me.id));
  assert.equal(clientPress(world, me, { spell: PW_SHIELD }, world.time).sent, true);
  run(world, 100, systems);
  assert.deepEqual(failed(world, me, PW_SHIELD).map((e) => [e.reason, e.result]), [["aura", "SPELL_FAILED_TARGET_AURASTATE"]]);
});

test("PW:S on the tank Saurfang hits: when he breaks it, Rapture gives her mana (47755, SA l.1792–1804)", () => {
  const { world, systems, me, boss } = asHealer();
  // After the playbook's first tank swap: his Rune of Blood on Valdris at 30 s, and Durgur taunts him off by the playbook's rule (seed 1).
  // A shield on Valdris at 25 s outlasted his last hits on him.
  run(world, 31000, systems);
  const tank = world.units[boss.target!]!;
  assert.equal(tank.role, "tank");
  me.pos = { x: tank.pos.x + 8, y: tank.pos.y };
  me.power = Math.trunc(me.maxPower! / 2);
  clientTargetUnit(world, me, tank.id, world.time);
  assert.equal(clientPress(world, me, { spell: PW_SHIELD }, world.time).sent, true);
  // Until he breaks it, within its 30 s: 10,622 against Durgur's swings of 1,600–2,500 (Durgur's own absorbs take a part): broken at 42.4 s.
  const held = () => tank.auras.some((a) => a.spell === PW_SHIELD && a.source === me.id);
  run(world, 100, systems);
  assert.ok(held(), "the shield on him");
  for (let i = 0; i < 290 && held(); i++) run(world, 100, systems);
  assert.ok(!tank.auras.some((a) => a.spell === PW_SHIELD && a.source === me.id), "the shield broke");
  assert.ok(eventsOf(world.events, "power").some((e) => e.unit === me.id && e.source === me.id && e.spell === RAPTURE_MANA && e.amount > 0));
});

test("Prayer of Mending on Valdris after the pull: it jumps when he is hit; the next holder's 48111 is hers with 4 charges", () => {
  const { world, systems, me, named } = asHealer();
  run(world, 25000, systems);
  const valdris = named("Valdris");
  me.pos = { x: valdris.pos.x + 8, y: valdris.pos.y };
  clientTargetUnit(world, me, valdris.id, world.time);
  assert.equal(clientPress(world, me, { spell: POM }, world.time).sent, true);
  run(world, 10000, systems);
  const next = inWorld(world).find((u) => u.id !== valdris.id && u.auras.some((a) => a.spell === POM_AURA && a.source === me.id));
  assert.ok(next, "a second holder");
  assert.equal(next!.auras.find((a) => a.spell === POM_AURA)!.charges, 4);
});
