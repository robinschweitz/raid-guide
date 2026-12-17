// The shaman's totems (17 Dec 2026): src/engine/summons.ts (the generic temporary summon) and src/engine/totems.ts (its totem layer),
// the totem scripts (src/engine/spells/scripts/totems.ts) and the rotations' totem condition.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { assignedSlots } from "../src/engine/director.ts";
import { canCast } from "../src/engine/spells/castable.ts";
import { summonInSlot, summonStateOf, totemSlotHeld, SUMMON_SLOT } from "../src/engine/spells/summonData.ts";
import { summonsOf } from "../src/engine/summons.ts";
import { kill } from "../src/engine/combat.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { notBuiltOf } from "../src/engine/spells/data.ts";
import { missingProvisions } from "../src/engine/raidBuffs.ts";
import type { Unit } from "../src/engine/types.ts";

function shaman(role: "melee" | "ranged" | "healer") {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Sturmfaust", cls: "shaman", role }];
  const slot = assignedSlots(playbook.raid, playbook).get(playbook.raid[0]);
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot!, controlledClass: "shaman" });
  const me = world.units.find((u) => u.ai.controlled)!;
  me.target = 0;
  const dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x + 2, y: dummy.pos.y };
  me.facing = Math.PI;
  const bar = barOf(`shaman:${role}`);
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  /** Presses and runs until the cast went (the GCD of the one before may hold it). */
  const cast = (spell: number) => {
    for (let i = 0; i < 20 && !world.events.some((e) => e.e === "spell" && e.unit === me.id && e.spell === spell); i++) { press(spell); run(world, 100, systems); }
    assert.ok(world.events.some((e) => e.e === "spell" && e.unit === me.id && e.spell === spell), `${spell} was cast`);
  };
  return { world, systems, me, dummy, press, cast };
}
const receivedOf = (u: Unit, spell: number) => u.received?.find((r) => r.spell === spell);

test("Strength of Earth Totem stands at the shaman's front right, 3 yd out, in the earth slot, and its owner receives 58646 with Enhancing Totems' 15 %", () => {
  const { world, systems, me, cast } = shaman("melee");
  cast(58643);
  run(world, 600, systems);
  const totem = summonInSlot(world, me, SUMMON_SLOT.TOTEM_EARTH)!;
  assert.ok(totem, "the earth slot's totem");
  assert.equal(totem.kind, "totem");
  assert.equal(totem.name, "Strength of Earth Totem VIII");
  assert.equal(totem.owner, me.id);
  assert.equal(totem.level, me.level, "Totem::InitStats: the owner's level (Totem.cpp l.77)");
  assert.equal(totem.maxHp, 5, "the effect's value (SE l.2551–2555)");
  // TARGET_DEST_CASTER_FRONT_RIGHT: −π/4 from the facing at DefaultTotemDistance 3 (S l.1750–1759; the shaman's reach 1.5 is less).
  const a = me.facing - Math.PI / 4;
  assert.ok(Math.abs(totem.pos.x - (me.pos.x + Math.cos(a) * 3)) < 1e-6 && Math.abs(totem.pos.y - (me.pos.y + Math.sin(a) * 3)) < 1e-6, `place ${JSON.stringify(totem.pos)}`);
  const soe = receivedOf(me, 58646);
  assert.ok(soe, "Strength of Earth received");
  if (!soe) return;
  assert.equal(soe.from, totem.id);
  // 155 × 1.15 (Enhancing Totems 52456 effect 0: ADD_PCT_MODIFIER ALL_EFFECTS 15 on 58646's family flag 0x10000).
  assert.equal(soe.amounts?.[0], 178);
  // The cast's instant (the client's cast, the time its spells use: an aura's end likewise).
  const client = world.events.find((e) => e.e === "clientCast" && e.unit === me.id && e.spell === 58643);
  const castAt = client?.e === "clientCast" ? client.at : Number.NaN;
  assert.equal(summonStateOf(totem)!.until, castAt + 300_000, "its 300 s (SpellDuration, SE l.2470–2474)");
});

test("Windfury Totem's haste with Improved Windfury Totem: 16 + 4", () => {
  const { world, systems, me, cast } = shaman("melee");
  cast(8512);
  run(world, 600, systems);
  assert.equal(receivedOf(me, 8515)?.amounts?.[0], 20);
});

test("Magma Totem burns the dummy from the totem every 2 s and goes after its 21 s; Fire Nova needs a fire totem and bursts from it", () => {
  const { world, systems, me, dummy, cast } = shaman("melee");
  assert.equal(canCast(world, me, { spell: 61657, target: dummy.id }, world.time), "aura", "no fire totem: SPELL_FAILED_CUSTOM_ERROR 83");
  cast(58734);
  const totem = summonInSlot(world, me, SUMMON_SLOT.TOTEM_FIRE)!;
  assert.ok(totem, "the fire slot's Magma Totem");
  run(world, 6100, systems);
  const magma = world.events.filter((e) => e.e === "damage" && e.source === totem.id && e.unit === dummy.id && e.spell === 58735);
  assert.ok(magma.length >= 2, `Magma's pulses ${magma.length}`);
  cast(61657);
  run(world, 300, systems);
  assert.ok(world.events.some((e) => e.e === "damage" && e.source === me.id && e.unit === dummy.id && e.spell === 61654), "Fire Nova's 61654 from the shaman at the totem");
  run(world, 21_000, systems);
  assert.equal(summonInSlot(world, me, SUMMON_SLOT.TOTEM_FIRE), undefined, "Magma Totem's 21 s ran out");
  assert.ok(!world.present.includes(totem.id));
});

test("Totem of Wrath: the owner's spell power 57663, the enemy's 30708 from the totem, the glyph's 63283; a second fire totem replaces it", () => {
  const { world, systems, me, dummy, cast } = shaman("ranged");
  cast(57722);
  run(world, 600, systems);
  const totem = summonInSlot(world, me, SUMMON_SLOT.TOTEM_FIRE)!;
  assert.ok(receivedOf(me, 57663), "Totem of Wrath's spell power received");
  assert.ok(dummy.auras.some((a) => a.spell === 30708 && a.source === totem.id), "30708 on the dummy from the totem");
  const glyph = me.auras.find((a) => a.spell === 63283);
  assert.ok(glyph, "the Glyph of Totem of Wrath's 63283");
  assert.equal(glyph!.amounts?.[0], 84, "30 % of 57663's 280 (SHA l.120)");
  cast(58704);
  run(world, 600, systems);
  assert.ok(!world.present.includes(totem.id), "the old fire totem unsummoned (TempSummon::InitStats l.232–244)");
  assert.ok(!dummy.auras.some((a) => a.spell === 30708), "its enemy aura gone with it");
  assert.ok(!receivedOf(me, 57663), "its spell power gone with it");
  const searing = summonInSlot(world, me, SUMMON_SLOT.TOTEM_FIRE)!;
  run(world, 5000, systems);
  assert.ok(world.events.some((e) => e.e === "damage" && e.source === searing.id && e.unit === dummy.id && e.spell === 58702), "Searing Totem's attack");
});

test("Mana Tide Totem: 10 % of the owner's health, its owner's mana back; Healing Stream heals from the totem; the water slot holds one", () => {
  const { world, systems, me, cast } = shaman("healer");
  me.power = Math.trunc(me.maxPower! / 2);
  cast(16190);
  const tide = summonInSlot(world, me, SUMMON_SLOT.TOTEM_WATER)!;
  assert.equal(tide.maxHp, Math.trunc(Math.fround(Math.fround(me.maxHp * 10) / 100)), "SE l.2548–2549");
  const before = me.power!;
  run(world, 3100, systems);
  assert.ok(world.events.some((e) => e.e === "spell" && e.unit === tide.id && e.spell === 39609), "39609 from the totem");
  assert.ok(me.power! > before, `mana ${before} → ${me.power}`);
  assert.equal(totemSlotHeld(world, me, 58757), true, "Mana Tide holds the water slot for Healing Stream (ShamanTriggers.cpp l.395–399)");
  cast(58757);
  const stream = summonInSlot(world, me, SUMMON_SLOT.TOTEM_WATER)!;
  assert.notEqual(stream, tide);
  me.hp = me.maxHp - 5000;
  run(world, 2100, systems);
  assert.ok(world.events.some((e) => e.e === "heal" && e.unit === me.id && e.spell === 52042), "Healing Stream's 52042");
});

test("The owner's death unsummons its totems (Totem::Update l.44–48), and their buffs go", () => {
  const { world, systems, me, cast } = shaman("melee");
  cast(58643);
  cast(8512);
  run(world, 600, systems);
  assert.equal(summonsOf(world, me).length, 2);
  kill(world, me);
  run(world, 600, systems);
  assert.equal(summonsOf(world, me).length, 0);
});

test("The totem condition: up while this spell's totem stands within 30 yd", () => {
  const { world, systems, me, cast } = shaman("melee");
  assert.equal(totemSlotHeld(world, me, 58643), false);
  cast(58643);
  run(world, 200, systems);
  assert.equal(totemSlotHeld(world, me, 58643), true);
  me.pos = { x: me.pos.x + 40, y: me.pos.y };
  assert.equal(totemSlotHeld(world, me, 58643), false, "beyond 30 yd (GetDistance)");
});

test("No double count: a runner shaman's kit totems are not missing provisions (it casts them), the model shaman's still are", () => {
  const { world, me } = shaman("melee");
  const kit = KITS["shaman:melee"]!;
  const totems = notBuiltOf("shaman:melee").filter((n) => kit.includes(n.spell)).map((n) => n.spell);
  assert.ok(totems.includes(58643) && totems.includes(8512), `the model shaman's totems ${totems}`);
  const missing = missingProvisions(world).filter((m) => m.owner === me.id).map((m) => m.spell);
  for (const s of totems) assert.ok(!missing.includes(s), `${s} not missing for the runner`);
});
