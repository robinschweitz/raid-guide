// The silence primitive [Fable, 7 Dec 2026]: a player's silence on a player (Shield of the Templar's 63529 from a charmed paladin's Avenger's
// Shield 48827). Refusal by PreventionType SILENCE only (CheckCasterAuras S l.7222–7223: castable.ts planCast, SPELL_FAILED_SILENCED); the
// interrupt at application of a cast under way of that type, with no school lock (HandleAuraModSilence SAE l.3167–3194: creature.ts
// silenceApplied); the bots fall through to what they can still do; the DR group DIMINISHING_SILENCE (SpellMgr.cpp l.269–270:
// spells/diminishing.ts); Dispel Magic cures it; a silenced model's spell output waits, by its class (Fable).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { holds, withCharms } from "./charm-helpers.ts";
import { charmedCaster } from "./charm-cast-helpers.ts";
import { requestCast } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { planCast, type RefusalDetail } from "../src/engine/spells/castable.ts";
import { serverCastRequest } from "../src/engine/spells/spellQueue.ts";
import { setAim } from "../src/engine/casters.ts";
import { cureTarget } from "../src/engine/healTarget.ts";
import { silenceApplied } from "../src/engine/creature.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { recordOf, spellInfo, PREVENTION } from "../src/engine/spells/data.ts";
import { DR_GROUPS } from "../src/engine/spells/diminishing.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { run } from "../src/engine/world.ts";
import { addThreat, reselectVictim, victim } from "../src/engine/combat.ts";
import { errorText, serverError } from "../src/training/actionBar.ts";
import { parseGlobalStrings } from "../src/training/GlobalStrings.ts";
import { ClientArchives } from "../src/gateway/ClientArchives.ts";
import type { Unit } from "./charm-helpers.ts";

const AVENGERS_SHIELD = 48827, SILENCE = 63529, FLASH_HEAL = 48071, GREATER_HEAL = 48063, DISPEL_MAGIC = 988, FIREBALL = 42833;
const HAMMER_OF_THE_RIGHTEOUS = 53595, SHIELD_OF_RIGHTEOUSNESS = 61411, AUTO_ATTACK = 6603;
const auraOf = (u: Unit) => u.auras.find((a) => a.spell === SILENCE);

/** A charmed Durgur 10 yd from the priest Stalorent, every other runner held; his Avenger's Shield silences him (and up to two more). */
function silencedPriest() {
  const c = charmedCaster("Durgur", "Stalorent", 10, { quiet: true });
  const from = c.cast(AVENGERS_SHIELD, c.victim, 1200);
  const held = auraOf(c.victim);
  assert.ok(held, "Stalorent silenced");
  return { ...c, from, held: held! };
}

test("Shield of the Templar's 63529 on a player: MOD_SILENCE, 3 s, PreventionType SILENCE, Mechanic 9 in DIMINISHING_SILENCE (type PLAYER, not limited)", () => withCharms(() => {
  const r = recordOf(SILENCE)!;
  assert.deepEqual(r.effects.map((e) => [e.effect, e.aura]), [[6, 27]]);
  assert.equal(r.mechanic, 9);
  assert.equal(r.family, 8, "SPELLFAMILY_ROGUE");
  assert.deepEqual(r.familyFlags, [0, 0, 0], "no rogue case of GetDiminishingReturnsGroupForSpell (SpellMgr.cpp l.199–214) holds it");
  assert.equal(r.icon, 3016, "not Crippling Poison's icon 163");
  assert.deepEqual(DR_GROUPS[SILENCE], { group: "silence", type: "player", limited: false });
  const c = silencedPriest();
  assert.equal(c.held.max, 3000);
  assert.equal(c.held.until - c.held.since!, 3000);
  assert.deepEqual(c.victim.diminishing!.silence, { hitCount: 1, hitTime: c.held.since, stack: 1 });
}));

// His swing: a priest runner does not swing (swing.ts startAttack: MELEE_SPECS) and his kit has no wand (Shoot 5019 is not exported); the
// paladin's swing under a silence is the bots' test below.
test("a silenced priest cannot start Flash Heal (SPELL_FAILED_SILENCED, the client's path and the HUD's key too)", () => withCharms(() => {
  const c = silencedPriest();
  const friend = c.unit("Khaonan");
  const detail: RefusalDetail = {};
  assert.equal(planCast(c.world, c.victim, { spell: FLASH_HEAL, target: friend.id }, c.world.time, detail), "aura");
  assert.equal(detail.result, "SPELL_FAILED_SILENCED");
  // The client's request (spellQueue.ts serverCastRequest): castFailed names the result, which the HUD shows as it is (S7c2).
  const from = c.world.events.length;
  serverCastRequest(c.world, c.victim, { spell: FLASH_HEAL, target: friend.id }, c.world.time);
  c.run(50);
  const failed = eventsOf(c.world.events.slice(from), "castFailed").filter((e) => e.unit === c.victim.id);
  assert.deepEqual(failed.map((e) => [e.spell, e.reason, e.result]), [[FLASH_HEAL, "aura", "SPELL_FAILED_SILENCED"]]);
  assert.equal(serverError(failed[0]!.reason, FLASH_HEAL, failed[0]!.result), "SPELL_FAILED_SILENCED");
}));

test("a cast under way of PreventionType SILENCE is cut at the silence's application, with no school lock", () => withCharms(() => {
  const c = charmedCaster("Durgur", "Stalorent", 10, { quiet: true });
  const friend = c.unit("Khaonan");
  friend.pos = { x: c.victim.pos.x + 5, y: c.victim.pos.y };
  if (c.victim.z !== undefined) friend.z = c.victim.z;
  const priest = casterState(c.victim)!;
  priest.cooldowns = {}; priest.gcd = {};
  setAim(c.victim, { hold: "busy" });
  requestCast(c.victim, { spell: GREATER_HEAL, target: friend.id }, c.world.time);
  c.run(100);
  assert.equal(priest.casting?.spell, GREATER_HEAL, "Greater Heal under way");
  const from = c.cast(AVENGERS_SHIELD, c.victim, 1000);
  const held = auraOf(c.victim)!;
  assert.ok(held, "silenced");
  assert.equal(priest.casting, null, "cut");
  assert.ok(!eventsOf(c.world.events.slice(from), "heal").some((e) => e.source === c.victim.id && e.spell === GREATER_HEAL), "no Greater Heal landed");
  // HandleAuraModSilence locks no school (SAE l.3167–3194): with the silence gone, the holy school casts at once.
  c.victim.auras = c.victim.auras.filter((a) => a !== held);
  assert.equal(c.victim.prohibited, undefined);
  assert.equal(typeof planCast(c.world, c.victim, { spell: GREATER_HEAL, target: friend.id }, c.world.time), "object");
}));

test("the silence ends after 3 s and casting resumes; a second one within the 15 s reset lasts half (DIMINISHING_LEVEL_2)", () => withCharms(() => {
  const c = silencedPriest();
  const friend = c.unit("Khaonan");
  const end = c.held.since! + 3000;
  c.run(end - c.world.time - c.world.step);
  assert.ok(c.world.time < end && holds(c.victim, SILENCE), "held one step before 3 s");
  assert.equal(planCast(c.world, c.victim, { spell: FLASH_HEAL, target: friend.id }, c.world.time), "aura");
  c.run(c.world.step);
  assert.ok(c.world.time >= end && !holds(c.victim, SILENCE), "gone at 3 s");
  casterState(c.victim)!.gcd = {};
  assert.equal(typeof planCast(c.world, c.victim, { spell: FLASH_HEAL, target: friend.id }, c.world.time), "object", "Flash Heal plans again");
  // The second within the window: half as long.
  c.state.cooldowns = {}; c.state.gcd = {};
  c.cast(AVENGERS_SHIELD, c.victim, 1200);
  const second = auraOf(c.victim)!;
  assert.ok(second, "silenced again");
  assert.equal(second.max, 1500);
  assert.equal(c.victim.diminishing!.silence!.hitCount, 2);
}));

test("Dispel Magic cures it: the priest's cure pick finds the silenced mage, the silence goes, his Fireball plans at once", () => withCharms(() => {
  const c = charmedCaster("Durgur", "Almaamanar", 10, { quiet: true });
  c.cast(AVENGERS_SHIELD, c.victim, 1200);
  const held = auraOf(c.victim);
  assert.ok(held, "Almaamanar silenced");
  assert.equal(recordOf(SILENCE)!.dispel, 1);
  assert.equal(planCast(c.world, c.victim, { spell: FIREBALL, target: c.me.id }, c.world.time), "aura");
  const priest = c.unit("Stalorent");
  priest.auras = priest.auras.filter((a) => a.spell !== SILENCE);
  priest.pos = { x: c.victim.pos.x + 5, y: c.victim.pos.y };
  if (c.victim.z !== undefined) priest.z = c.victim.z;
  assert.ok(cureTarget(c.world, priest, 1)?.auras.some((a) => a.spell === SILENCE), "the cure pick holds the silence");
  const state = casterState(priest)!;
  state.cooldowns = {}; state.gcd = {};
  if (state.casting) state.casting = null;
  requestCast(priest, { spell: DISPEL_MAGIC, target: c.victim.id }, c.world.time);
  c.run(300);
  assert.ok(!holds(c.victim, SILENCE), "dispelled");
  const mage = casterState(c.victim)!;
  mage.gcd = {};
  c.victim.facing = Math.atan2(c.me.pos.y - c.victim.pos.y, c.me.pos.x - c.victim.pos.x);
  assert.equal(typeof planCast(c.world, c.victim, { spell: FIREBALL, target: c.me.id }, c.world.time), "object");
}));

test("a silenced paladin bot falls through: no refused cast, no spell of PreventionType SILENCE, his swing and Hammer of the Righteous go on", () => withCharms(() => {
  const c = charmedCaster("Valdris", "Durgur", 3);
  const pal = c.victim;
  // The raid's one Dispel Magic (Stalorent's cure rule) would take the silence off within the window: he is charmed too.
  applyDominateMind(c.world, c.boss, c.unit("Stalorent"));
  // Marrowgar drops his charmed Valdris (combat.ts offline, ShouldBeOffline): Durgur takes him, so he stays in Durgur's reach.
  addThreat(c.boss, pal, 1e6, { ignoreModifiers: true });
  reselectVictim(c.world, c.boss);
  assert.equal(victim(c.world, c.boss), pal.id);
  const state = casterState(pal)!;
  state.cooldowns = {}; state.gcd = {};
  castTriggered(c.world, c.me, pal, SILENCE, c.world.time);
  const held = auraOf(pal);
  assert.ok(held, "Durgur silenced");
  // The whole fight, the bots' system included, for the silence's 3 s.
  const from = c.world.events.length;
  run(c.world, 2900, c.systems);
  assert.ok(holds(pal, SILENCE));
  const events = c.world.events.slice(from);
  assert.deepEqual(eventsOf(events, "castFailed").filter((e) => e.unit === pal.id), [], "nothing refused");
  const cast = eventsOf(events, "spell").filter((e) => e.unit === pal.id).map((e) => e.spell);
  for (const id of cast) assert.notEqual(spellInfo(id).cast.preventionType, PREVENTION.SILENCE, `spell ${id} cast while silenced`);
  assert.ok(cast.includes(HAMMER_OF_THE_RIGHTEOUS), `Hammer of the Righteous (PreventionType PACIFY) cast: ${cast.join(", ")}`);
  assert.ok(!cast.includes(SHIELD_OF_RIGHTEOUSNESS));
  assert.ok(eventsOf(events, "damage").some((e) => e.source === pal.id && e.spell === AUTO_ATTACK), "his swing hit");
}));

// Fable, 7 Dec 2026 (Q3a): silence stops casters, not physical attackers, by the model's class (bots.ts castsSpells).
test("a silenced model: the warlock's damage waits, the rogue's and the hunter's go on", () => withCharms(() => {
  const c = charmedCaster("Durgur", "Stellena", 3);
  const melee = c.unit("Teresa"), hunter = c.unit("Ocnan");
  assert.ok([c.victim, melee, hunter].every((u) => !casterState(u)), "all three are models");
  for (const u of [c.victim, melee, hunter]) castTriggered(c.world, c.me, u, SILENCE, c.world.time);
  assert.ok(holds(c.victim, SILENCE) && holds(melee, SILENCE) && holds(hunter, SILENCE));
  const from = c.world.events.length;
  run(c.world, 2000, c.systems);
  const dealt = (u: Unit) => eventsOf(c.world.events.slice(from), "damage").filter((e) => e.source === u.id).length;
  assert.equal(dealt(c.victim), 0, "the warlock model waits");
  assert.ok(dealt(melee) > 0, "the rogue model hits");
  assert.ok(dealt(hunter) > 0, "the hunter model shoots");
}));

test("a boss's silence on a player is not built (no trained boss silences one)", () => withCharms(() => {
  const c = charmedCaster("Durgur", "Stalorent", 3);
  assert.throws(() => silenceApplied(c.world, c.victim, c.boss, c.world.time), /a boss's silence on a player\) is not built/);
}));

const CLIENT_DIR = process.env["CLIENT_DIR"] ?? "F:/Wow/wow_second";
test("SPELL_FAILED_SILENCED is in GlobalStrings.lua in both locales, with the texts read on 7 Dec 2026", { skip: existsSync(`${CLIENT_DIR}/Data`) ? false : `no client at ${CLIENT_DIR}` }, async () => {
  const want = { enGB: "Can't do that while silenced", deDE: "Das geht nicht, wenn Ihr zum Schweigen gebracht wurdet." } as const;
  for (const locale of ["enGB", "deDE"] as const) {
    const chain = await ClientArchives.open(CLIENT_DIR, locale);
    try {
      const strings = parseGlobalStrings(new TextDecoder().decode(chain.read("Interface/FrameXML/GlobalStrings.lua")));
      assert.equal(errorText(strings, "SPELL_FAILED_SILENCED"), want[locale]);
    } finally { chain.close(); }
  }
});
