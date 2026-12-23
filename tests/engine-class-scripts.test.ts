// The server's done-damage and crit special cases by talent, glyph and debuff (Unit::SpellPctDamageModsDone U l.8270–8534, SpellTakenCritChance
// U l.9007–9104; 20 Dec 2026): Twisted Faith, the Glyph of Mind Flay, Death's Embrace, Soul Siphon, Improved Faerie Fire, Improved Insect Swarm.
import assert from "node:assert/strict";
import { test } from "node:test";
import data from "../src/generated/characters.json" with { type: "json" };
import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetMemo } from "../src/engine/character/sheet.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { damageDone, damageTaken } from "../src/engine/spells/damage.ts";
import { critChance } from "../src/engine/spells/rolls.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { absorbDamage } from "../src/engine/spells/absorb.ts";
import { unitRng } from "../src/engine/rng.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import type { Role } from "../src/engine/types.ts";

function lab(cls: string, role: Role, race: number) {
  const sheet = sheetMemo({ cls, role, race, icc: false, enhancements: false, buffs: [] });
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "dummy";
  const me = addUnit(world, { kind: "player", name: "Lab", cls, role, pos: { x: -20, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  const dummy = dummyModule.spawn(world, { x: 0, y: 0 }, 0);
  enableCaster(me, 0, world);
  const put = (spell: number) => applyAura(world, me, dummy, spellInfo(spell), 0, unitRng(world, me));
  const done = (spell: number, effect = 0, kind: "direct" | "dot" = "direct") => damageDone(world, me, dummy, spellInfo(spell), effect, 100_000, kind, 1);
  return { world, me, dummy, put, done, crit: (spell: number) => critChance(me, dummy, spellInfo(spell)) };
}
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a / b - 1) < 1e-4, `${what}: ${a} for ${b}`);

test("Shadow Word: Pain on the target gives Mind Flay the glyph's and Twisted Faith's 10 % each, Mind Blast Twisted Faith's", () => {
  const l = lab("priest", "ranged", 1);
  const flay = l.done(58381), blast = l.done(48127);
  l.put(48125);
  near(l.done(58381), flay * 1.1 * 1.1, "Mind Flay");
  near(l.done(48127), blast * 1.1, "Mind Blast");
});

test("Death's Embrace below 35 % health and Soul Siphon by the target's warlock auras", () => {
  const l = lab("warlock", "ranged", 1);
  const bolt = l.done(47809), soul = l.done(47855, 1, "dot");
  l.put(47813);
  near(l.done(47855, 1, "dot"), soul * 1.06, "Drain Soul with one warlock aura");
  l.put(47864); l.put(47843); l.put(59164);
  near(l.done(47855, 1, "dot"), soul * 1.18, "Drain Soul with four: at most 18 %");
  near(l.done(47809), bolt, "Shadow Bolt");
  l.dummy.hp = Math.floor(l.dummy.maxHp * 0.34);
  near(l.done(47809), bolt * 1.12, "Shadow Bolt below 35 %");
});

test("Improved Faerie Fire and Improved Insect Swarm raise the Balance druid's crit", () => {
  const l = lab("druid", "ranged", 4);
  const wrath = l.crit(48461), starfire = l.crit(48465);
  l.put(770);
  near(l.crit(48461), wrath + 3, "Wrath with Faerie Fire");
  l.put(48463);
  near(l.crit(48461), wrath + 3, "Wrath with Moonfire");
  near(l.crit(48465), starfire + 6, "Starfire with both");
});

test("Ebon Plague's 30 % on diseases: on AzerothCore only the Death Knight's own (U l.8745–8748), on Rising Gods everyone's", () => {
  const l = lab("priest", "ranged", 1), sheet = sheetMemo({ cls: "deathknight", role: "melee", spec: "unholy", race: 1, icc: false, enhancements: false, buffs: [] });
  const dk = addUnit(l.world, { kind: "player", name: "Dk", cls: "deathknight", role: "melee", pos: { x: -5, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  enableCaster(dk, 0, l.world);
  applyAura(l.world, dk, l.dummy, spellInfo(55078), 0, unitRng(l.world, dk));
  const taken = (by: typeof dk, spell: number, profile: "azerothcore" | "rising-gods") => damageTaken(by, l.dummy, spellInfo(spell), 100_000, "dot", profile);
  near(taken(l.me, 48300, "azerothcore"), 113_000, "Devouring Plague on AzerothCore");
  near(taken(l.me, 48300, "rising-gods"), 113_000 * 1.3, "Devouring Plague on Rising Gods");
  near(taken(l.me, 48125, "rising-gods"), 113_000, "Shadow Word: Pain, no disease");
  near(taken(dk, 55078, "azerothcore"), 113_000 * 1.3, "his own Blood Plague");
});

// Each class script our specs hold is read somewhere: a new one fails here instead of being left out in silence.
test("every OVERRIDE_CLASS_SCRIPTS value of a spec's talents and glyphs is known", () => {
  const read: Record<number, string> = {
    911: "Shatter, rolls.ts", 989: "Improved Blizzard, its own proc script", 2689: "Illumination", 4920: "Molten Fury", 4993: "Soul Siphon", 6428: "Dirty Deeds", 6579: "Dirty Deeds",
    6916: "Death's Embrace", 6917: "Death's Embrace", 6918: "Test of Faith, heal.ts", 6953: "Warbringer, charge.ts", 7012: "Revitalize", 7277: "Merciless Combat, Tundra Stalker",
    7282: "Crypt Fever, Ebon Plague", 7293: "Rage of Rivendare", 7377: "Twisted Faith", 7598: "Marked for Death", 7989: "Noxious Stings: a dispelled sting (U l.5032), no boss dispels", 7998: "Renewed Hope",
  };
  const d = data as unknown as { specs: Record<string, { talents: number[]; glyphs: number[] }>; spells: Record<string, { name: string; effects: { aura: number; misc: number }[] }> };
  const unknown = new Set<string>();
  for (const s of Object.values(d.specs)) for (const id of [...s.talents, ...s.glyphs]) for (const e of d.spells[id]?.effects ?? []) {
    if (e.aura === 112 && !read[e.misc]) unknown.add(`${id} ${d.spells[id]!.name}: ${e.misc}`);
    if (e.aura === 303) unknown.add(`${id} ${d.spells[id]!.name}: MOD_DAMAGE_DONE_VERSUS_AURASTATE`);
  }
  assert.deepEqual([...unknown], []);
});

test("Moonkin Form's passive takes 15 % off the damage while its holder is stunned, and nothing otherwise (D l.784–789)", () => {
  const MOONKIN_PASSIVE = 69366, HAMMER_OF_JUSTICE = 10308, PSYCHIC_SCREAM = 10890;
  const l = lab("druid", "ranged", 4);
  assert.ok(l.me.sheet!.auras.includes(MOONKIN_PASSIVE));
  const hit = (school = 1) => absorbDamage(l.world, l.dummy, l.me, 1001, school, null, "melee", 0);
  assert.deepEqual(hit(), { damage: 1001, absorbed: 0 });
  applyAura(l.world, l.dummy, l.me, spellInfo(PSYCHIC_SCREAM), 0, unitRng(l.world, l.dummy));
  assert.deepEqual(hit(), { damage: 1001, absorbed: 0 }, "feared, not stunned");
  applyAura(l.world, l.dummy, l.me, spellInfo(HAMMER_OF_JUSTICE), 0, unitRng(l.world, l.dummy));
  assert.deepEqual(hit(), { damage: 851, absorbed: 150 }, "stunned: CalculatePct(1001, 15) = 150");
  assert.deepEqual(hit(16), { damage: 851, absorbed: 150 }, "every school (mask 127)");
});
