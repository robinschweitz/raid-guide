// The warlock's charm table (17 Dec 2026): Banish 18647, Curse of Doom 47867, Death Coil 47860 and Shadowflame 61290 from a charmed
// Stellena (Dominate Mind, Player::UpdateCharmedAI: charmAi.ts), each buildable (checkCastable) and played at a raid player as AzerothCore
// plays it: the creature-type refusals (SpellInfo::CheckTargetCreatureType SI l.1906–1919), Death Coil's health leech (SE l.1706–1737,
// S l.2925–2946) with its fear, Shadowflame's DoT (spell_warl_shadowflame, WARL l.146–160), Curse of Doom's Doomguard case
// (spell_warl_curse_of_doom, WARL l.1066–1097) and Banish's second cast (spell_warl_banish, WARL l.517–542).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withCharms, holds } from "./charm-helpers.ts";
import { REFERENCE_ROTATIONS } from "./reference-rotations.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { cancelCast } from "../src/engine/spells/cast.ts";
import { stopAttack } from "../src/engine/spells/swing.ts";
import { inWorld } from "../src/engine/world.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";
import { planCast } from "../src/engine/spells/castable.ts";
import { checkCastable, checkTargetCreatureType } from "../src/engine/spells/cast.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { healingDone, healingTaken } from "../src/engine/spells/heal.ts";
import { requestCast } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { setAim } from "../src/engine/casters.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { spellScripts } from "../src/engine/spells/hooks.ts";
import { unitRng } from "../src/engine/rng.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { run } from "../src/engine/world.ts";
import { bots } from "../src/engine/bots.ts";
import { marrowgarHazards } from "../src/engine/bosses/marrowgar/script.ts";
import "../src/engine/spells/scripts/index.ts";

const BANISH = 18647, CURSE_OF_DOOM = 47867, DEATH_COIL = 47860, SHADOWFLAME = 61290, SHADOWFLAME_DOT = 61291;
const f = Math.fround;

/**
 * charm-helpers.ts charmWorld's Marrowgar 10N, 20 s in, with the Affliction rotation beside the reference ones, so that Stellena casts
 * through the spell runner (the reference set keeps her a model).
 */
function warlockWorld() {
  const playbook = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
  const rotations = { ...REFERENCE_ROTATIONS, "warlock:ranged": ROTATIONS["warlock:ranged"]! };
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook, rotations });
  run(world, 20_000, systems);
  const unit = (name: string): Unit => { const u = inWorld(world).find((x) => x.name === name); if (!u) throw new Error(`no ${name}`); return u; };
  const boss = inWorld(world).find((u) => u.kind === "boss")!;
  const me = unit("Stellena"), state = casterState(me)!;
  // Her own decider held; no cast under way; no cooldown or GCD left.
  setAim(me, { hold: "busy" });
  if (state.casting) cancelCast(world, me, world.time);
  stopAttack(me);
  state.cooldowns = {}; state.gcd = {};
  // Neither the bots system (a charmed stand-in) nor Marrowgar's hazards (charm-cast-helpers.ts).
  const without = systems.filter((s) => s !== bots && s !== marrowgarHazards);
  return { world, systems: without, unit, boss, me, state };
}

/** charm-cast-helpers.ts charmedCaster for Stellena in warlockWorld: charmed by Dominate Mind, the victim `gap` yards beyond her reach. */
function charmedStellena(victimName: string, gap: number, opts: { quiet?: boolean } = {}) {
  const w = warlockWorld();
  const { world, me, boss, unit } = w;
  const victim = unit(victimName);
  applyDominateMind(world, boss, me);
  setAim(me, { hold: "charmed" });
  if (opts.quiet) for (const u of world.present.map((id) => world.units[id]!)) if (u !== me && u.kind === "player" && casterState(u)) setAim(u, { hold: "busy" });
  victim.pos = { x: me.pos.x + gap + me.combatReach + victim.combatReach, y: me.pos.y };
  if (me.z !== undefined) victim.z = me.z; else delete victim.z;
  const cast = (spell: number, target: Unit = victim, ms = 4000): number => {
    const from = world.events.length;
    requestCast(me, { spell, target: target.id }, world.time);
    run(world, ms, w.systems);
    return from;
  };
  return { ...w, victim, cast };
}

test("the four table spells and Shadowflame's DoTs are buildable (checkCastable; the DoTs triggered)", () => {
  for (const id of [BANISH, CURSE_OF_DOOM, DEATH_COIL, SHADOWFLAME]) checkCastable(spellInfo(id), false);
  for (const id of [SHADOWFLAME_DOT, 47960]) checkCastable(spellInfo(id), true);
});

test("Banish 18647 at a raid player is refused: TargetCreatureType 12 (demon, elemental) against a humanoid, SPELL_FAILED_TARGET_IS_PLAYER (SI l.1819–1825)", () => withCharms(() => {
  const c = charmedStellena("Almaamanar", 10);
  const detail: { result?: string } = {};
  assert.equal(planCast(c.world, c.me, { spell: BANISH, target: c.victim.id }, c.world.time, detail), "target");
  assert.equal(detail.result, "SPELL_FAILED_TARGET_IS_PLAYER");
  const from = c.cast(BANISH, c.victim, 2500);
  assert.equal(eventsOf(c.world.events.slice(from), "spell").filter((e) => e.unit === c.me.id && e.spell === BANISH).length, 0);
  assert.ok(!holds(c.victim, BANISH));
}));

test("Curse of Doom 47867: never a player (SI l.1908–1916, before the creature type), SPELL_FAILED_TARGET_IS_PLAYER; any creature passes", () => withCharms(() => {
  const c = charmedStellena("Almaamanar", 10);
  const detail: { result?: string } = {};
  assert.equal(planCast(c.world, c.me, { spell: CURSE_OF_DOOM, target: c.victim.id }, c.world.time, detail), "target");
  assert.equal(detail.result, "SPELL_FAILED_TARGET_IS_PLAYER");
  assert.equal(checkTargetCreatureType(c.world, spellInfo(CURSE_OF_DOOM), c.victim), false);
  assert.equal(checkTargetCreatureType(c.world, spellInfo(CURSE_OF_DOOM), c.boss), true);
}));

test("Curse of Doom 47867 from an uncharmed Stellena at Marrowgar: cast and held", () => {
  const { world, systems, boss, me } = warlockWorld();
  assert.equal(typeof planCast(world, me, { spell: CURSE_OF_DOOM, target: boss.id }, world.time), "object");
  requestCast(me, { spell: CURSE_OF_DOOM, target: boss.id }, world.time);
  run(world, 1000, systems);
  assert.ok(boss.auras.some((a) => a.spell === CURSE_OF_DOOM && a.source === me.id), "Marrowgar holds her Curse of Doom");
});

test("Curse of Doom's AfterEffectRemove (WARL l.1080–1091): only a death removal of an expired aura at an honor or XP target calls for the Doomguard; at the fight's boss the cast without the summon, elsewhere not built", () => {
  const { world, boss, me } = warlockWorld();
  const curse = () => applyAura(world, me, boss, spellInfo(CURSE_OF_DOOM), world.time, unitRng(world, me));
  // Removed by death with time left (IsExpired false), or expired without a death: nothing.
  removeAuraEntry(world, boss, curse(), "death", world.time);
  const expired = curse();
  expired.until = world.time;
  removeAuraEntry(world, boss, expired, "expire", world.time);
  // Another caster that is no player: Load fails (l.1075–1078), the hook never runs.
  const byBoss = applyAura(world, boss, boss, spellInfo(CURSE_OF_DOOM), world.time, unitRng(world, boss));
  byBoss.until = world.time;
  removeAuraEntry(world, boss, byBoss, "death", world.time);
  // The last tick's kill: removed by death at its end, Marrowgar (level 83) above her gray level 71.
  const last = curse();
  last.until = world.time;
  const from = world.events.length;
  removeAuraEntry(world, boss, last, "death", world.time);
  assert.deepEqual(world.events.slice(from).filter((e) => e.e === "spell" && e.spell === 18662).map((e) => e.e === "spell" && e.unit), [me.id], "the cast at the boss, whose death ends the fight");
  // A holder whose death does not end the fight: the Doomguard would fight on, not built.
  const other = curse();
  other.until = world.time;
  boss.kind = "spike";
  try { assert.throws(() => removeAuraEntry(world, boss, other, "death", world.time), /Doomguard 18662 .* is not built/); } finally { boss.kind = "boss"; }
});

test("Death Coil 47860 from a charmed Stellena: the leech's damage at the hit, 300 % of it (EffectValueMultiplier 3) healed on her before the damage, and the fear", () => withCharms(() => {
  const c = charmedStellena("Almaamanar", 10, { quiet: true });
  c.me.hp = Math.trunc(c.me.maxHp / 4);
  const victimHp = c.victim.hp;
  const from = c.cast(DEATH_COIL, c.victim, 2500);
  const events = c.world.events.slice(from);
  const hits = eventsOf(events, "damage").filter((e) => e.source === c.me.id && e.unit === c.victim.id && e.spell === DEATH_COIL);
  assert.equal(hits.length, 1, "one hit");
  const dealt = hits[0]!.amount;
  assert.ok(dealt > 0);
  const heals = eventsOf(events, "heal").filter((e) => e.source === c.me.id && e.unit === c.me.id && e.spell === DEATH_COIL);
  assert.equal(heals.length, 1, "one leech heal on her");
  const heal = heals[0]!;
  // uint32(−GetHealthGain(−damage) × 3), then her done (0 for a leech spell) and taken bonuses as HEAL; not a crit.
  const spell = spellInfo(DEATH_COIL);
  const want = healingTaken(c.me, c.me, spell, healingDone(c.me, c.me, spell, 0, Math.trunc(f(Math.min(dealt, victimHp) * f(3))), undefined, { kind: "direct" }), { kind: "direct" });
  assert.equal(heal.amount + (heal.overheal ?? 0), want);
  assert.ok(!heal.crit);
  assert.ok(events.indexOf(heal) < events.indexOf(hits[0]!), "the heal before the damage log (S l.2925–2956)");
  // Effect 1's MOD_FEAR on the raid player: he flees (SetControlled FLEEING); its own damage at the apply does not break it (SAE l.1223–1240).
  assert.ok(holds(c.victim, DEATH_COIL), "the fear on him");
  assert.equal(c.victim.move.kind, "flee");
}));

test("Shadowflame 61290 from a charmed Stellena: the cone's damage, then its DoT 61291 at the hit unit (WARL l.146–160) ticking every 2 s", () => withCharms(() => {
  const c = charmedStellena("Almaamanar", 3, { quiet: true });
  c.me.facing = Math.atan2(c.victim.pos.y - c.me.pos.y, c.victim.pos.x - c.me.pos.x);
  const from = c.cast(SHADOWFLAME, c.victim, 9000);
  const events = c.world.events.slice(from);
  const hit = eventsOf(events, "damage").find((e) => e.source === c.me.id && e.unit === c.victim.id && e.spell === SHADOWFLAME);
  assert.ok(hit && hit.amount > 0, "the cone hit him");
  const dotAura = eventsOf(events, "aura").find((e) => e.unit === c.victim.id && e.spell === SHADOWFLAME_DOT && e.on);
  assert.ok(dotAura, "the DoT applied");
  assert.ok(events.indexOf(dotAura!) < events.indexOf(hit!), "cast at HIT_TARGET, before the hit's damage is dealt");
  const ticks = eventsOf(events, "damage").filter((e) => e.source === c.me.id && e.unit === c.victim.id && e.spell === SHADOWFLAME_DOT && e.tick);
  assert.equal(ticks.length, 4, "8 s at 2 s");
  assert.ok(ticks.every((e) => e.amount > 0));
}));

test("Banish's BeforeHit (WARL l.517–542): an immune hit removes the caster's own Banish; any other result, or another caster's, leaves it", () => {
  const { world, unit, me } = warlockWorld();
  // The aura as a hit leaves it (auras.ts applyAura; a stun on a creature is not built, so on a raid player: the script reads only the holder's auras).
  const target = unit("Almaamanar"), other = unit("Valdris");
  const before = spellScripts.spell_warl_banish!.beforeHit!;
  const banish = applyAura(world, me, target, spellInfo(BANISH), world.time, unitRng(world, me));
  before(world, me, target, spellInfo(BANISH), null, world.time);
  before(world, me, target, spellInfo(BANISH), "miss", world.time);
  before(world, other, target, spellInfo(BANISH), "immune", world.time);
  assert.ok(target.auras.includes(banish));
  before(world, me, target, spellInfo(BANISH), "immune", world.time);
  assert.ok(!target.auras.includes(banish));
});
