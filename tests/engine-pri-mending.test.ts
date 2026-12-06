// S7a2 Task 2: Prayer of Mending. 48113's TRIGGER_SPELL_WITH_VALUE (SE l.808–980) puts 48111 with 1043 at the raid target (57); 48111's
// aura 225 (SAE l.7044–7090): at a damage taken, the holder heals itself with 33110 (the priest's done bonus, PRI l.769–817) and the
// aura jumps with one charge less to the raid member within 20 yd missing the most health (GN l.1538–1586, the whole raid).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { casterState, spellRunner } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { byPriest, heldOf, neverCrit, priestLab, priestSheet } from "./priest-helpers.ts";

const POM = 48113, POM_AURA = 48111, POM_HEAL = 33110, POM_VISUAL = 41637;

function mended(target: "tank" | "model" | "priest", sheet = priestSheet([])) {
  const l = priestLab(() => null, { enable: true, runnerTank: true, sheet });
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: POM, target: l[target].id }])));
  run(l.world, 200, l.systems);
  return l;
}

test("48113 at Valdris: 48111 from her, 5 charges, 30 s, amount 1043 with her spell mods (no done bonus at the cast)", () => {
  const l = mended("tank");
  const aura = heldOf(l.tank, POM_AURA, l.priest)!;
  assert.ok(aura);
  assert.equal(aura.charges, 5);
  assert.equal(aura.until! - aura.since!, 30000);
  assert.equal(aura.amounts?.[0], 1043, "the value: 48113's effect 0 with her spell mods (none touch it: follow the data)");
});

test("a hit on Valdris: he heals himself with 33110 from her, and 48111 jumps to Teresa (most health missing within 20 yd) with 4 charges", () => {
  const l = mended("tank");
  l.model.hp = Math.trunc(l.model.maxHp / 4);
  l.model.pos = { x: 10, y: 8 };
  const from = l.world.events.length;
  dealDamage(l.world, l.dummy, l.tank, 0, 1000);
  const heals = eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === POM_HEAL);
  assert.equal(heals.length, 1);
  assert.equal(heals[0]!.unit, l.tank.id);
  assert.equal(heals[0]!.source, l.priest.id, "the priest is the original caster (SE l.1547–1663)");
  assert.equal(heldOf(l.tank, POM_AURA), undefined);
  const next = heldOf(l.model, POM_AURA, l.priest)!;
  assert.equal(next.charges, 4);
  assert.equal(eventsOf(l.world.events.slice(from), "spell").filter((e) => e.spell === POM_VISUAL && e.unit === l.tank.id && e.target === l.model.id).length, 1);
});

test("the jump never goes to the holder, nor beyond 20 yd; with no one in range the aura ends after the heal", () => {
  const l = mended("tank");
  l.model.pos = { x: 40, y: 0 };
  l.priest.pos = { x: -30, y: 0 };
  dealDamage(l.world, l.dummy, l.tank, 0, 1000);
  assert.equal(heldOf(l.tank, POM_AURA), undefined);
  assert.equal(heldOf(l.model, POM_AURA), undefined);
  assert.equal(heldOf(l.priest, POM_AURA), undefined);
});

test("five hits, five heals; the last holder's aura ends with no jump", () => {
  const l = mended("tank");
  let heals = 0;
  for (let k = 0; k < 5; k++) {
    const holder = [l.tank, l.model, l.priest].find((u) => heldOf(u, POM_AURA, l.priest))!;
    const from = l.world.events.length;
    dealDamage(l.world, l.dummy, holder, 0, 500);
    heals += eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === POM_HEAL).length;
    l.world.time += 100;
  }
  assert.equal(heals, 5);
  assert.ok(![l.tank, l.model, l.priest].some((u) => heldOf(u, POM_AURA)));
  // The visuals in flight land, Teresa's (a model holder's: state.ts missilesOf) too, and do nothing (cast.ts DUMMY_NO_EFFECT).
  run(l.world, 1000, l.systems);
  assert.equal((l.model.ai.missiles as unknown[] | undefined)?.length ?? 0, 0);
});

test("ties go to the later member in raid order [I]: everyone at full health, the jump from Valdris goes to the last in range", () => {
  const l = mended("tank");
  l.model.hp = l.model.maxHp; l.priest.hp = l.priest.maxHp;
  l.model.pos = { x: 10, y: 5 };
  dealDamage(l.world, l.dummy, l.tank, 0, 500);
  // Raid order is unit id order: Stalorent, Valdris, Teresa. The last match among equals wins (UnitLastSearcher).
  assert.ok(heldOf(l.model, POM_AURA, l.priest));
});

test("PoM at a model: Teresa's hit by a model swing procs it (procModelVictim)", () => {
  const l = mended("model");
  const from = l.world.events.length;
  dealDamage(l.world, l.dummy, l.model, 0, 500);
  assert.equal(eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === POM_HEAL && e.unit === l.model.id).length, 1);
});

test("the heal adds Twin Disciplines twice (the script's AddPct, then the spell mod in the done bonus), as AzerothCore does", () => {
  // Her premade's Twin Disciplines is rank 5, 52803: effect 0 an ADD_PCT_MODIFIER of SPELLMOD_DAMAGE at 5 whose mask holds PoM's flags[1]
  // 0x20 (Spell.dbc read 6 Dec 2026). The script's AddPct (PRI l.795–798): 1043 + int32(1043 × 5 / 100) = 1095 before the done bonus (the
  // heal's `rolled`); Spiritual Healing and Divine Providence are not on her sheet. The done bonus then takes SPELLMOD_DAMAGE again.
  const l = mended("tank", neverCrit(priestSheet([])));
  dealDamage(l.world, l.dummy, l.tank, 0, 500);
  // Her heal log (heal.ts healBySpell: the priest is the healer, the original caster) holds the value before the done bonus.
  const heal = casterState(l.priest)!.heals.find((h) => h.spell === POM_HEAL)!;
  assert.equal(heal.rolled, 1095);
  assert.ok(heal.heal > 1095, "the done bonus on top");
});
