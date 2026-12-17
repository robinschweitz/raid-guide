// The Subtlety Rogue (17 Dec 2026, specs.ts SPECS["rogue:melee:subtlety"], mod-playerbots' PremadeSpecName.4.2 "subtlety pve"): its sheet,
// its bot on the training dummy (server/rotations/subtlety-rogue.json, Wowhead's Subtlety guide), its kit on the bar, and the mechanics built
// for it, each against its AzerothCore rule (S = Spells/Spell.cpp, SE = Spells/SpellEffects.cpp, U = Entities/Unit/Unit.cpp, SAU =
// Spells/SpellAuras.cpp, ROG = scripts/Spells/spell_rogue.cpp, IT = scripts/Spells/spell_item.cpp under .pb-build/src/server/).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf, ATTACK_BUTTON } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { POWER, spellInfo } from "../src/engine/spells/data.ts";
import { comboPointsOf } from "../src/engine/spells/combo.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { KITS, ROTATION_SPELLS, SPECS, specKeyOf } from "../src/engine/character/specs.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { absorbDamage } from "../src/engine/spells/absorb.ts";
import { heldForm, FORM_SHADOW_DANCE } from "../src/engine/spells/stealth.ts";
import { lookFor } from "../src/training/Looks.ts";
import { pctOfMaxHealth } from "../src/engine/spells/heal.ts";
import { spellBaseDamageBonusTaken } from "../src/engine/spells/damage.ts";
import { assignedSlots } from "../src/engine/director.ts";
import type { Unit } from "../src/engine/types.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";

const KEY = "rogue:melee:subtlety";
const HEMORRHAGE = 48660, EVISCERATE = 48668, SLICE = 6774, RUPTURE = 48672, SHADOW_DANCE = 51713, AMBUSH = 48691, GARROTE = 48676;
const SHADOWSTEP = 36554, SHADOWSTEP_BUFF = 36563, VANISH = 26889, STEALTH = 1784, PREMEDITATION = 14183, PREPARATION = 14185;
const MOS_BUFF = 31665, HAT_TRIGGERED = 51699, HAT_PROC = 52916, CHEAT_DEATH_COOLDOWN = 31231, CHEATING_DEATH = 45182;

const held = (u: Unit, spell: number) => u.auras.find((a) => a.spell === spell && a.since !== undefined);

/** The rogue alone on the dummy (or with a mage in her party), controlled, behind the dummy at 2 yd. */
function lab(withMage = false) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Schatten", cls: "rogue", role: "melee", spec: "subtlety" }, ...(withMage ? [{ name: "Almaamanar", cls: "mage", role: "ranged" }] : [])];
  const slot = assignedSlots(playbook.raid, playbook).get(playbook.raid[0])!;
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot, controlledClass: "rogue" });
  const me = world.units.find((u) => u.ai.controlled)!;
  const dummy = world.units[0]!;
  me.target = dummy.id;
  const back = dummy.facing + Math.PI;
  me.pos = { x: dummy.pos.x + 2 * Math.cos(back), y: dummy.pos.y + 2 * Math.sin(back) };
  me.facing = Math.atan2(dummy.pos.y - me.pos.y, dummy.pos.x - me.pos.x);
  const bar = barOf(specKeyOf(me));
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  const failed = (spell: number, from: number) => world.events.slice(from).find((e) => e.e === "castFailed" && e.unit === me.id && e.spell === spell);
  const landed = (spell: number, from: number) => world.events.slice(from).some((e) => (e.e === "damage" || e.e === "miss") && e.source === me.id && e.spell === spell);
  return { world, systems, me, dummy, bar, press, failed, landed };
}

test("the sheet: the premade's talents, a dagger main hand, the melee hit at the 8 % cap against a level-83 boss", () => {
  const s = sheetOf({ cls: "rogue", role: "melee", spec: "subtlety", race: lookFor("Schatten", "rogue").race, icc: false });
  assert.equal(SPECS[KEY]!.spec, "subtlety");
  // The passive talents on the sheet: Master of Subtlety 31223, Cheat Death 31228, Honor Among Thieves 51701, Serrated Blades 14173, Dirty Deeds 14083.
  for (const t of [31223, 31228, 51701, 14173, 14083]) assert.ok(s.auras.includes(t), `talent ${t}`);
  assert.equal(s.mainHand!.entry, 49982, "Heartpierce, a dagger");
  // 8 % against a level-83 boss (the brief's cap): the premade's gear and talents (no hit talent in Subtlety's build).
  assert.ok(s.meleeHit >= 8, `melee hit ${s.meleeHit}`);
  // Expertise 16 against the 26 that removes a level-83 boss's dodge: 10 short (docs/GAPS.md; the guide's gear is not expertise-capped).
  assert.equal(s.expertise, 16);
});

test("the kit is on the bar and every rotation name is a kit spell", () => {
  const bar = barOf(KEY);
  for (const id of KITS[KEY]!) assert.ok(bar.spells.includes(id), `${id} on the bar`);
  assert.equal(bar.spells[0], ATTACK_BUTTON);
  const names = ROTATION_SPELLS[KEY]!;
  for (const [name, id] of Object.entries(names)) if (name !== "sunderArmorDebuff") assert.ok(KITS[KEY]!.includes(id), `${name} ${id} in the kit`);
  assert.ok(ROTATIONS[KEY], "the rotation is registered");
});

test("the bot on the dummy: no error, its builders, finishers and Shadow Dance, real damage", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  // The default raid with the Subtlety Rogue in Teresa's place: Honor Among Thieves needs the crits of a party.
  playbook.raid = DEFAULT_RAID.map((m) => (m.name === "Teresa" ? { name: "Schatten", cls: "rogue", role: "melee", spec: "subtlety" } : m));
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 3, difficulty: "10n", start: "pull", playbook });
  const rogue = world.units.find((u) => u.name === "Schatten")!;
  assert.equal(specKeyOf(rogue), KEY);
  run(world, 120_000, systems);
  const casts = (spell: number) => world.events.filter((e) => e.e === "spell" && e.unit === rogue.id && e.spell === spell).length;
  for (const id of [HEMORRHAGE, SLICE, RUPTURE, EVISCERATE, SHADOW_DANCE, AMBUSH, GARROTE, VANISH, SHADOWSTEP]) assert.ok(casts(id) > 0, `${id} cast: ${casts(id)}`);
  // Honor Among Thieves from the party's crits: 52916 at the rogue, her 51699 (a bot's selection, bots.ts).
  assert.ok(world.events.filter((e) => e.e === "aura" && e.spell === HAT_TRIGGERED && e.unit === rogue.id && e.on).length > 10, "51699 from the party's crits");
  // Master of Subtlety from the Vanish before the dance.
  assert.ok(world.events.some((e) => e.e === "aura" && e.spell === MOS_BUFF && e.unit === rogue.id && e.on), "31665");
  const damage = world.events.filter((e) => e.e === "damage" && e.source === rogue.id).reduce((a, e) => a + (e.e === "damage" ? e.amount : 0), 0);
  assert.ok(damage / 120 > 2000, `damage per second ${Math.round(damage / 120)}`);
});

test("Hemorrhage: a combo point (SE l.3618–3621) and its debuff of 10 charges: +75 physical taken, +40 % with the glyph", () => {
  const { world, systems, me, dummy, press } = lab();
  for (let i = 0; i < 10 && !held(dummy, HEMORRHAGE); i++) { me.power = 100; press(HEMORRHAGE); run(world, 1100, systems); }
  const debuff = held(dummy, HEMORRHAGE);
  assert.ok(debuff, "the debuff on the dummy");
  assert.ok(comboPointsOf(me, dummy) >= 1, "a combo point on the dummy");
  // MOD_DAMAGE_TAKEN 75 (Spell.dbc effect 2, misc 1: physical), the Glyph of Hemorrhage 56807's ADD_PCT_MODIFIER 40 on it: 105.
  assert.ok(me.sheet!.auras.includes(56807), "the glyph");
  assert.equal(debuff!.amounts?.[2], 105);
  // SpellBaseDamageBonusTaken (U l.8881–8890): of the physical school only; a DoT counts it (no PROC_FLAG_TAKEN_PERIODIC on 48660).
  assert.equal(spellBaseDamageBonusTaken(dummy, 1, "direct"), 105);
  assert.equal(spellBaseDamageBonusTaken(dummy, 1, "dot"), 105);
  assert.equal(spellBaseDamageBonusTaken(dummy, 4, "direct"), 0);
  // Each melee hit taken spends a charge (procCharges 10, the generated proc entry's taken-hit flags): the swings the ability started.
  const before = debuff!.charges!;
  assert.ok(before <= 10, `charges ${before}`);
  const from = world.events.length;
  run(world, 4000, systems);
  const hits = world.events.slice(from).filter((e) => e.e === "damage" && e.source === me.id && e.unit === dummy.id && !e.tick && e.spell === 6603).length;
  assert.ok(hits > 0, "white hits");
  assert.equal(held(dummy, HEMORRHAGE)?.charges ?? 0, Math.max(0, before - hits), `charges after ${hits} hits`);
});

test("Hemorrhage deals 50 % more with a dagger in the main hand (SE l.3622–3626)", () => {
  // The same rolls with the main hand read as a dagger and as a sword (subclass 7): the sword's normalized attack power is 2.4 s, the dagger's
  // 1.7 s (GetAPMultiplier U l.13305–13328, melee.ts apMultiplier), so the dagger's hit is 1.5 × (r + a × 1.7) / (r + a × 2.4) of the sword's,
  // r the weapon roll and a the attack power / 14: between 1 and 1.5. Without the 50 % it would be below 1.
  const first = (subclass: number | null) => {
    const { world, systems, me, dummy, press } = lab();
    const hand = me.sheet!.mainHand as { subclass: number };
    const own = hand.subclass;
    if (subclass !== null) hand.subclass = subclass;
    try {
      for (let i = 0; i < 10; i++) {
        const from = world.events.length;
        me.power = 100; press(HEMORRHAGE); run(world, 1100, systems);
        const hit = world.events.slice(from).find((e) => e.e === "damage" && e.source === me.id && e.spell === HEMORRHAGE && e.unit === dummy.id);
        if (hit && hit.e === "damage") return { amount: hit.amount, crit: !!hit.crit, i, me };
      }
    } finally { hand.subclass = own; }
    throw new Error("no Hemorrhage hit");
  };
  const dagger = first(null), sword = first(7);
  assert.equal(dagger.i, sword.i, "the same rolls");
  assert.equal(dagger.crit, sword.crit);
  // Above 1 only with the 50 % (the dagger's normalization alone gives less than the sword's), below 1.5 by the normalization.
  const ratio = dagger.amount / sword.amount;
  assert.ok(ratio > 1.1 && ratio < 1.5, `dagger ${dagger.amount}, sword ${sword.amount}: ${ratio}`);
});

test("Shadow Dance: Ambush and Garrote without Stealth (FORM_SHADOW_DANCE 13 and MOD_IGNORE_SHAPESHIFT, S l.5946–5967)", () => {
  const { world, systems, me, press, failed, landed } = lab();
  me.power = 100;
  assert.deepEqual(press(AMBUSH), ["SPELL_FAILED_ONLY_SHAPESHIFT"], "refused without Stealth or the dance");
  run(world, 100, systems);
  let from = world.events.length;
  run(world, 1000, systems);
  press(SHADOW_DANCE); run(world, 100, systems);
  assert.ok(held(me, SHADOW_DANCE), "the dance");
  assert.equal(heldForm(me), FORM_SHADOW_DANCE);
  run(world, 1000, systems);
  from = world.events.length;
  me.power = 100; press(AMBUSH); run(world, 100, systems);
  assert.ok(!failed(AMBUSH, from) && landed(AMBUSH, from), "Ambush in the dance");
  run(world, 1000, systems);
  from = world.events.length;
  me.power = 100; press(GARROTE); run(world, 100, systems);
  assert.ok(!failed(GARROTE, from), "Garrote in the dance");
});

test("Premeditation: two combo points kept while a finisher or a builder does not spend them; they go back at its expiry (SAE l.5171–5185)", () => {
  const { world, systems, me, dummy, press, failed } = lab();
  press(SHADOW_DANCE); run(world, 1100, systems);
  let from = world.events.length;
  press(PREMEDITATION); run(world, 100, systems);
  assert.ok(!failed(PREMEDITATION, from), "Premeditation in the dance");
  assert.equal(comboPointsOf(me, dummy), 2);
  const aura = held(me, PREMEDITATION)!;
  assert.ok(aura, "the RETAIN_COMBO_POINTS aura");
  // Out of reach and without a target: no swing, no builder; at the aura's end the two points go.
  me.target = null as unknown as number;
  me.pos = { x: me.pos.x + 60, y: me.pos.y };
  run(world, aura.until - world.time + 100, systems);
  assert.equal(held(me, PREMEDITATION), undefined);
  assert.equal(comboPointsOf(me, dummy), 0, "the retained points taken back");
  from = world.events.length;
});

test("Premeditation's points stay when a builder adds to them; the builder removes the aura (S l.4430–4434)", () => {
  const { world, systems, me, dummy, press } = lab();
  press(SHADOW_DANCE); run(world, 1100, systems);
  press(PREMEDITATION); run(world, 100, systems);
  for (let i = 0; i < 10 && comboPointsOf(me, dummy) < 3; i++) { me.power = 100; press(HEMORRHAGE); run(world, 1100, systems); }
  assert.ok(comboPointsOf(me, dummy) >= 3, `${comboPointsOf(me, dummy)} points`);
  assert.equal(held(me, PREMEDITATION), undefined, "the builder's gain removed the aura");
  const points = comboPointsOf(me, dummy);
  me.target = null as unknown as number;
  me.pos = { x: me.pos.x + 60, y: me.pos.y };
  run(world, 21_000, systems);
  assert.equal(comboPointsOf(me, dummy), points, "a removal by a builder takes nothing back");
});

test("Shadowstep: behind the target, +20 % to the next ability (36563) and the speed (44373)", () => {
  const { world, systems, me, dummy, press } = lab();
  me.pos = { x: dummy.pos.x + 15 * Math.cos(dummy.facing), y: dummy.pos.y + 15 * Math.sin(dummy.facing) };
  press(SHADOWSTEP); run(world, 200, systems);
  assert.ok(held(me, SHADOWSTEP_BUFF), "36563");
  assert.ok(held(me, 44373), "44373");
  const dx = me.pos.x - dummy.pos.x, dy = me.pos.y - dummy.pos.y;
  // Behind: on the side opposite the dummy's facing.
  assert.ok(dx * Math.cos(dummy.facing) + dy * Math.sin(dummy.facing) < 0, "behind the dummy");
  assert.ok(Math.hypot(dx, dy) < 5, `close: ${Math.hypot(dx, dy)}`);
});

test("Master of Subtlety: 31665 at Stealth's apply, for 6 s after its removal (SAU l.1928–1946, SE l.4180–4192)", () => {
  const { world, systems, me, dummy } = lab();
  me.target = null as unknown as number;
  me.pos = { x: dummy.pos.x + 80, y: dummy.pos.y };
  run(world, 100, systems);
  castTriggered(world, me, me, STEALTH, world.time);
  const buff = held(me, MOS_BUFF);
  assert.ok(buff, "31665 in Stealth");
  assert.equal(buff!.amounts?.[0], 10, "Master of Subtlety rank 3's 10 %");
  run(world, 3000, systems);
  assert.ok(held(me, MOS_BUFF), "kept in Stealth");
  const at = world.time;
  removeAuraEntry(world, me, held(me, STEALTH)!, "cancel", at);
  run(world, 50, systems);
  assert.ok(held(me, MOS_BUFF), "6 s more");
  assert.equal(held(me, MOS_BUFF)!.until, at + 6000);
  run(world, 6100, systems);
  assert.equal(held(me, MOS_BUFF), undefined, "gone after 6 s");
});

test("Preparation ends Shadowstep's and Vanish's cooldowns, not Shadow Dance's (ROG l.456–514)", () => {
  const { world, systems, me, press } = lab();
  const cds = casterState(me)!.cooldowns;
  cds[SHADOWSTEP] = world.time + 20_000;
  cds[VANISH] = world.time + 120_000;
  cds[SHADOW_DANCE] = world.time + 60_000;
  press(PREPARATION); run(world, 100, systems);
  assert.equal(cds[SHADOWSTEP], undefined);
  assert.equal(cds[VANISH], undefined);
  assert.ok((cds[SHADOW_DANCE] ?? 0) > world.time, "Shadow Dance still cools down");
  assert.ok((cds[PREPARATION] ?? 0) > world.time, "Preparation's own cooldown");
});

test("Cheat Death: a killing blow leaves 10 % health at 33 %, then 31231 blocks it for a minute (ROG l.189–208)", () => {
  const { world, me, dummy } = lab();
  const half = Math.trunc(me.maxHp / 2);
  let tries = 0, saved: { damage: number; absorbed: number } | null = null;
  for (; tries < 40 && !saved; tries++) {
    me.hp = half;
    const r = absorbDamage(world, dummy, me, 100_000, 1, null, "melee", world.time);
    if (r.absorbed) saved = r;
    else assert.equal(r.damage, 100_000, "not absorbed at all");
  }
  assert.ok(saved, `saved within ${tries} blows`);
  assert.ok(tries > 1, "not every blow: a 33 % chance");
  assert.equal(half - saved!.damage, pctOfMaxHealth(me, 10), "down to 10 % of her maximum");
  assert.ok(held(me, CHEATING_DEATH), "45182");
  assert.equal(casterState(me)!.cooldowns[CHEAT_DEATH_COOLDOWN], world.time + 60_000);
  // Within the minute a second killing blow is not absorbed.
  for (let i = 0; i < 10; i++) assert.equal(absorbDamage(world, dummy, me, 100_000, 1, null, "melee", world.time).damage, 100_000);
  // At or below 10 % the whole blow (l.201–207).
  delete casterState(me)!.cooldowns[CHEAT_DEATH_COOLDOWN];
  for (let i = 0; i < 40; i++) {
    me.hp = 10;
    const r = absorbDamage(world, dummy, me, 100_000, 1, null, "melee", world.time);
    if (r.absorbed) { assert.equal(r.damage, 0); return; }
  }
  assert.fail("no save at low health");
});

test("Honor Among Thieves: a party member's crit gives the rogue a combo point by 52916, at most one a second (ROG l.957–1036)", () => {
  const { world, systems, me, dummy } = lab(true);
  const mage = world.units.find((u) => u.name === "Almaamanar")!;
  // The rogue stands out of the swing's reach and casts nothing; her target stays the dummy (51699's explicit target).
  me.pos = { x: dummy.pos.x - 10, y: dummy.pos.y };
  run(world, 60_000, systems);
  const procs = world.events.filter((e) => e.e === "spell" && e.spell === HAT_PROC && e.unit === mage.id);
  const gains = world.events.filter((e) => e.e === "aura" && e.spell === HAT_TRIGGERED && e.unit === me.id && e.on);
  assert.ok(procs.length > 0, "the mage's crits cast 52916");
  assert.ok(gains.length > 0, "51699 on the rogue");
  for (let i = 1; i < gains.length; i++) assert.ok(gains[i]!.t - gains[i - 1]!.t >= 1000, "one a second");
  assert.ok(comboPointsOf(me, dummy) > 0, "combo points on the dummy");
  assert.equal(casterState(me)!.powerType, POWER.ENERGY);
});

test("Heartpierce 71880: its proc gives a rogue Invigoration 71882, the energy one (IT l.5462–5507)", () => {
  const { world, systems, me } = lab();
  castTriggered(world, me, me, 71882, world.time);
  assert.ok(held(me, 71882), "71882");
  assert.equal(spellInfo(71882).effects.find((e) => e.i === 0)!.misc, POWER.ENERGY);
  me.power = 0;
  run(world, 2050, systems);
  assert.ok(me.power >= 4, `energy ${me.power}`);
});
