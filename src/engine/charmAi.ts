// The charm of a player by a creature (Lady Deathwhisper's Dominate Mind): its start and end (Unit::SetCharmedBy U l.14297–14499,
// RemoveCharmedBy U l.14501–14626) and Player::UpdateCharmedAI (PU l.1977–2194) on its 1 s timer (PU l.92–103), for runner units.
// Charmed runners Task 4: the forms; Task 10: the AI.

import type { Unit, World } from "./types.ts";
import type { CharacterInput } from "./character/sheet.ts";
import { SPECS, WARRIOR_STANCES } from "./character/specs.ts";
import { remadeSheet } from "./character/held.ts";
import { AURA_EFFECTS, POWER, recordOf, specTalentsOf, spellInfo } from "./spells/data.ts";
import { removeAuraEntry } from "./combat.ts";
import { setRunicPower } from "./spells/runes.ts";
import { checkShapeshift } from "./spells/castable.ts";
import { auraEffectsOf } from "./spells/mods.ts";
import { SPELL_SPECIFIC, spellSpecificOf } from "./spells/spellSpecific.ts";
import { AURA } from "./spells/mods.ts";
import { auraHooks, castHooks } from "./spells/hooks.ts";
import { casterState } from "./spells/state.ts";
import { maxHealthAfter } from "./spells/stamina.ts";
import { rescaleOnSheet } from "./spells/swing.ts";
import { bossOf } from "./bosses/index.ts";
import { emit, inWorld } from "./world.ts";
import { chase, follow, stopMoving } from "./movement.ts";
import { angleTo, dist3 } from "./geometry.ts";
import { pick, range, unitRng } from "./rng.ts";
import { charmerOf, isEnemyOf } from "./spells/friendly.ts";
import { charmRowOf } from "./spells/data.ts";
import { isControlled } from "./spells/mods.ts";
import { startAttack, stopAttack } from "./spells/swing.ts";
import { stopAutoRepeat } from "./spells/autoRepeat.ts";
import { setAim } from "./casters.ts";
import { requestCast } from "./spells/runner.ts";
import { castTriggered } from "./spells/cast.ts";
import type { CasterState } from "./spells/state.ts";
import type { CharmSlot } from "./charm.ts";

/** The spec's self buffs that are a shapeshift (an APPLY_AURA SPELL_AURA_MOD_SHAPESHIFT 36): Tree of Life 33891, Moonkin, Cat, Bear, the stances. */
/** A warrior's stance cast in the fight (sheet.ts CharacterInput.stance) is his form in the spec's place. */
export const formBuffsOf = (unit: Unit): number[] => {
  const stance = unit.sheet?.input.stance;
  if (stance !== undefined) return [stance];
  return unit.role ? (SPECS[`${unit.cls}:${unit.role}`]?.self ?? []).filter((id) => (recordOf(id)?.effects ?? []).some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_SHAPESHIFT)) : [];
};

/**
 * The unit's sheet made from `input`, swapped in as received.ts setReceived swaps one: the maximum health moved (maxHealthAfter), the
 * health cut to a lower maximum (SetMaxHealth U l.12103–12104), the swing timers rescaled (rescaleOnSheet), a mana caster's maximum mana
 * set and its mana cut to a lower one (SetMaxPower U l.12183–12184). The raid buffs map again (an owned area aura of the form, Tree of
 * Life's 34123, comes and goes with the sheet's auras: raidBuffs.ts offersTo).
 */
function swapSheet(world: World, unit: Unit, input: CharacterInput, at: number): void {
  const before = unit.sheet!;
  const after = remadeSheet(unit.name, before, input);
  if (after === before) return;
  unit.maxHp = maxHealthAfter(unit, before, after);
  if (unit.hp > unit.maxHp) unit.hp = unit.maxHp;
  rescaleOnSheet(unit, () => { unit.sheet = after; }, at);
  if (casterState(unit)?.powerType === POWER.MANA && unit.maxPower !== undefined) {
    unit.maxPower = after.maxMana;
    if ((unit.power ?? 0) > unit.maxPower) unit.power = unit.maxPower;
  }
  if (world.run?.buffs) world.run.buffs.dirty = true;
}

/**
 * SetCharmedBy's RemoveAurasByType(SPELL_AURA_MOD_SHAPESHIFT) for a player charmed by a non-player (U l.14487–14488): the sheet remade
 * without its form self buff (and so without what the form brings: sheet.ts CharacterInput.without, FORM_PASSIVES, the stance-bound
 * talents), its owned area auras off at the next raid-buff map, this step (Tree of Life's 34123: raidBuffs.ts offersTo offers an area
 * provision only while its owner's sheet holds it). Nothing puts it back at the charm's end (U l.14501–14626) [Fable, 6 Dec 2026, Q7].
 */
export function removeForms(world: World, unit: Unit, at: number): void {
  if (!unit.sheet) return;
  const forms = formBuffsOf(unit).filter((id) => unit.sheet!.auras.includes(id));
  if (!forms.length) return;
  unit.ai.formsTaken = [...formsTaken(unit), ...forms];
  swapSheet(world, unit, { ...unit.sheet.input, without: [...(unit.sheet.input.without ?? []), ...forms] }, at);
}

/**
 * The forms a charm took and nothing has put back yet (unit.ai.formsTaken): only these come back, so a sheet made without its form on
 * purpose (a reference character's caster-form segment, sheet.ts CharacterInput.without) never casts it or gets it back.
 */
export const formsTaken = (unit: Unit): number[] => (unit.ai.formsTaken as number[] | undefined) ?? [];

/**
 * The form back on the sheet: a runner's form spell's hit on itself (cast.ts, through castHooks.restoreForm), or a model's at the charm's
 * end [I] [Fable, 7 Dec 2026, Q4]. A sheet a test or a lab changed keeps its candidate filter (held.ts remadeSheet), which would leave the
 * form out: an error.
 */
export function restoreForm(world: World, unit: Unit, form: number, at: number): void {
  if (!unit.sheet) throw new Error(`${unit.name}: a form ${form} back on a unit without a sheet`);
  // A warrior's stance that no charm took is a stance change (17 Dec 2026).
  if (WARRIOR_STANCES.has(form) && !formsTaken(unit).includes(form)) return changeStance(world, unit, form, at);
  if (!formsTaken(unit).includes(form) || !(unit.sheet.input.without ?? []).includes(form)) throw new Error(`${unit.name}: form ${form} was not taken by a charm (charmAi.ts removeForms)`);
  const left = formsTaken(unit).filter((id) => id !== form);
  if (left.length) unit.ai.formsTaken = left; else delete unit.ai.formsTaken;
  const without = unit.sheet.input.without!.filter((id) => id !== form);
  const { without: _w, ...rest } = unit.sheet.input;
  swapSheet(world, unit, without.length ? { ...rest, without } : rest, at);
  if (!unit.sheet.auras.includes(form)) throw new Error(`${unit.name}: form ${form} did not come back on its sheet (a changed sheet's candidate filter, held.ts remadeSheet)`);
}

/** SPELLFAMILY_WARRIOR 4; Stance Mastery's and Tactical Mastery's SpellIconID 139 (HandleAuraModShapeshift SAE l.2216–2238). */
const FAMILY_WARRIOR = 4, STANCE_MASTERY_ICON = 139;
/** SPELL_AURA_OVERRIDE_CLASS_SCRIPTS 112 of misc 831: Defensive Tactics (Unit::IsScriptOverriden, SAE l.2209–2213). */
const OVERRIDE_CLASS_SCRIPTS = 112, DEFENSIVE_TACTICS = 831;
/** FORM_DEFENSIVESTANCE 18; FORM_BATTLESTANCE 17 … FORM_BERSERKERSTANCE 19 (SharedDefines.h ShapeshiftForm). */
const FORM_DEFENSIVESTANCE = 18;
/** SPELL_ATTR0_NOT_SHAPESHIFTED 0x00010000, SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED 0x00080000 (SharedDefines.h l.386, l.463). */
const ATTR0_NOT_SHAPESHIFTED = 0x00010000, ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED = 0x00080000;

/**
 * A warrior's stance cast (17 Dec 2026): the new stance aura's apply (AuraEffect::HandleAuraModShapeshift SAE l.2009–2175) removes the old
 * stance (RemoveAurasByType(SPELL_AURA_MOD_SHAPESHIFT), l.2104–2106), whose removal (l.2205–2245):
 * - cuts the rage to what the warrior keeps: Defensive Tactics' amount × 10 when leaving Defensive Stance (a held OVERRIDE_CLASS_SCRIPTS 831:
 *   neither premade has the talent, an error if held), plus × 10 the effect 0 value of every warrior spell of SpellIconID 139 he knows
 *   (Stance Mastery 12678, the trainer's, specs.ts CLASS_PASSIVES) and every such talent (Tactical Mastery 12677), whatever the stance
 *   (l.2214–2238); SetPower with its SMSG_POWER_UPDATE (l.2239–2240) only when he has more;
 * - takes off his own auras whose Stances the new stance is not in (HandleShapeshiftBoosts l.1641–1655: Aura::IsRemovedOnShapeLost, SA
 *   l.1158–1161: the caster's own, with Stances, without SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED or SPELL_ATTR0_NOT_SHAPESHIFTED; a passive
 *   one is the sheet's);
 * - cancels the waiting next-swing spell its stance no longer allows (l.1657–1660).
 * The new stance's passive and its stance-bound talents are the sheet's (sheet.ts FORM_PASSIVES and `fits`; HandleShapeshiftBoosts l.1445–1500),
 * which is remade with the stance (sheet.ts CharacterInput.stance) as a charm's removal remakes it (swapSheet). The power stays rage (l.2111–
 * 2113: the power type changes only between powers). A stance a charm took earlier is no longer owed back.
 */
export function changeStance(world: World, unit: Unit, stance: number, at: number): void {
  const sheet = unit.sheet!;
  const form = sheet.form;
  if (form >= 17 && form <= 19) {
    let keep = 0;
    const tactics = auraEffectsOf(unit).filter((e) => e.aura === OVERRIDE_CLASS_SCRIPTS && e.misc === DEFENSIVE_TACTICS);
    if (form === FORM_DEFENSIVESTANCE && tactics.length) throw new Error(`${unit.name}: Defensive Tactics' rage at a stance change (SAE l.2209–2213) is not built`);
    const known = [...sheet.auras, ...specTalentsOf(`${unit.cls}:${unit.role}`)];
    for (const id of new Set(known)) {
      const r = recordOf(id);
      if (!r || r.family !== FAMILY_WARRIOR || r.icon !== STANCE_MASTERY_ICON) continue;
      const e0 = r.effects.find((e) => e.i === 0);
      if (!e0 || e0.dieSides > 1 || e0.perLevel) throw new Error(`spell ${id}: a rolled or levelled rage kept at a stance change is not built`);
      keep += e0.points * 10;
    }
    if ((unit.power ?? 0) > keep) setRunicPower(world, unit, keep, true, false, POWER.RAGE);
  }
  const bit = 1 << (spellInfo(stance).effects.find((e) => e.aura === AURA.MOD_SHAPESHIFT)!.misc - 1);
  for (const a of [...unit.auras]) {
    if (a.source !== unit.id) continue;
    const r = recordOf(a.spell);
    if (!r || !r.stances || (r.attributesEx[1]! & ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED) || (r.attributes & ATTR0_NOT_SHAPESHIFTED)) continue;
    if (!(r.stances & bit)) removeAuraEntry(world, unit, a, "default", at);
  }
  const state = casterState(unit);
  const newForm = spellInfo(stance).effects.find((e) => e.aura === AURA.MOD_SHAPESHIFT)!.misc;
  if (state?.melee.next && checkShapeshift(spellInfo(state.melee.next.spell), newForm)) state.melee.next = null;
  const { without, stance: _old, ...rest } = sheet.input;
  const left = (without ?? []).filter((id) => !WARRIOR_STANCES.has(id));
  swapSheet(world, unit, { ...rest, ...(left.length ? { without: left } : {}), stance }, at);
  const owed = formsTaken(unit).filter((id) => !WARRIOR_STANCES.has(id));
  if (owed.length) unit.ai.formsTaken = owed; else delete unit.ai.formsTaken;
  if (unit.sheet!.form !== newForm) throw new Error(`${unit.name}: stance ${stance} did not come onto the sheet (a changed sheet's candidate filter, held.ts remadeSheet)`);
}

/** A form spell's hit puts the form back (cast.ts hitTarget); a slot, since cast.ts sits below held.ts and swing.ts. */
castHooks.restoreForm = restoreForm;

/**
 * Unit::CastStop (U l.1371–1376): every current spell from CURRENT_FIRST_NON_MELEE_SPELL on (the generic cast, the channel, the auto-repeat
 * slot) is interrupted, InterruptSpell(type, false, withInstant true) → Spell::cancel (cast.ts cancelCast; autoRepeat.ts stopAutoRepeat).
 */
function castStop(world: World, unit: Unit, state: CasterState, at: number): void {
  if (state.casting) castHooks.cancel!(world, unit, at);
  if (state.autoRepeat) stopAutoRepeat(state);
}

// The charm's start and end on a player (a runner aura of a boss module's `charms`), once each, not every step [Fable, 7 Dec 2026, accepted]:
// - the start, SetCharmedBy (U l.14297–14499): CastStop and AttackStop (l.14345–14346), the shapeshifts off (l.14487–14488: removeForms),
//   the runner's decider held ("charmed": the charm AI plays it, bots.ts → charmStep); its move stops [I] (SetCharmedBy's StopMoving,
//   l.14389–14393, is a creature's; a player's client loses control, SetClientControl l.14417, and a bot's own moves are capture 2's
//   question; the stop the Deathwhisper script made at the charm before Task 12, kept);
// - the end, RemoveCharmedBy (U l.14501–14626): CastStop and AttackStop (l.14532–14533), StopMoving with MovementExpired (l.14535–14539: the
//   charm AI's chase ends); the per-charm state goes; the rotation and the plan take him again at the next step (bots.ts sets the aim).
//   A model's form back [I], a runner's by bots.ts's form rule (PB RestoDruidStrategy.cpp l.19–20, l.29) [Fable, 7 Dec 2026, Q1, Q4].
// A model unit (no runner state): only the move's stop at both and its forms.
auraHooks.on((world, unit, aura, applied, at) => {
  if (unit.kind !== "player" || !world.boss || !bossOf(world.boss).charms.includes(aura.spell)) return;
  const state = casterState(unit);
  if (applied) {
    if (state) {
      castStop(world, unit, state, at);
      stopAttack(unit);
      setAim(unit, { hold: "charmed" });
    }
    stopMoving(world, unit);
    removeForms(world, unit, at);
  } else {
    if (state) {
      castStop(world, unit, state, at);
      stopAttack(unit);
    }
    stopMoving(world, unit);
    // The per-charm state ends with the charm; the timer (m_charmUpdateTimer, P l.410) is never cleared and carries into the next
    // [Fable, 6 Dec 2026].
    delete unit.ai.charmAi;
    if (!state) for (const id of formsTaken(unit)) restoreForm(world, unit, id, at);
  }
});

// ---- Player::UpdateCharmedAI (charmed runners Task 10) ----

/** The class mask "Mages" (PU l.2013–2016): CLASS_MAGE, CLASS_WARLOCK, CLASS_DRUID, CLASS_HUNTER, CLASS_PRIEST. */
export const MAGES: ReadonlySet<string> = new Set(["mage", "warlock", "druid", "hunter", "priest"]);
/** Player::Update's charm timer step (PU l.97). */
export const CHARM_TICK = 1000;
/** The target search (PU l.2042): `GetMap()->IsDungeon() ? 100 : 30`; every module with a charm (ICC) is a raid map, a dungeon. */
const TARGET_SEARCH = 100;
/** PET_FOLLOW_DIST and PET_FOLLOW_ANGLE (PetDefines.h l.206–207): MoveFollow(charmer, …) when nothing can be attacked (PU l.2059–2064). */
const PET_FOLLOW_DIST = 2, PET_FOLLOW_ANGLE = Math.fround(Math.PI) / 2;

/** The charm's own state (`unit.ai.charmAi`), cleared at the charm's end: the victim it chose. */
export interface CharmAiState { victim: number }
/** m_charmUpdateTimer (P l.410): on the unit, outside the charm's state, never cleared [Fable, 6 Dec 2026]. */
/** Whether every charm aura on the unit ends at this step (its `until` reached: combat.ts expireAuras removes it this step). */
function charmEndsNow(world: World, unit: Unit): boolean {
  const charms = bossOf(world.boss!).charms;
  return unit.auras.filter((a) => charms.includes(a.spell)).every((a) => a.until <= world.time);
}
const timerOf = (unit: Unit): number => (unit.ai.charmTimer as number | undefined) ?? 0;

/** WorldObject::GetDistance (O l.1304–1308): the exact distance less both object sizes (combat reaches), at least 0. */
export function charmDistance(a: Unit, b: Unit): number {
  const d = dist3(a.pos, a.z, b.pos, b.z) - a.combatReach - b.combatReach;
  return d > 0 ? d : 0;
}

/** WorldObject::IsWithinDistInMap (O l.1261–1269, l.1386–1389): the 3D centre distance at most `d` + both object sizes. */
const withinDist = (a: Unit, b: Unit, d: number): boolean => dist3(a.pos, a.z, b.pos, b.z) <= d + a.combatReach + b.combatReach;

/**
 * Player::Update's charm part (PU l.92–103) for one engine step: charmed (its charmer a module's charm aura's source), the timer adds the
 * step; at 1000 or more it goes to 0 and, the charmer alive, one UpdateCharmedAI runs. A unit not charmed does nothing (the timer keeps its
 * value).
 */
export function charmStep(world: World, unit: Unit): void {
  const charmer = charmerOf(world, unit);
  if (charmer === null) return;
  // Player::Update runs Unit::Update first (PU l.76), whose _UpdateSpells (U l.548) lets an aura at its end go before the charm part
  // (PU l.92): in the step the charm's aura ends, the unit is no longer charmed there. Ours expires auras after the bots (scenario.ts
  // systemsFor, combat.ts expireAuras), so the charm part looks ahead at the aura's end (seen in Task 16's engine runs: a decision on the
  // charm's last step cast Cone of Cold with the charm gone).
  if (charmEndsNow(world, unit)) return;
  unit.ai.charmTimer = timerOf(unit) + world.step;
  if (timerOf(unit) < CHARM_TICK) return;
  unit.ai.charmTimer = 0;
  const by = world.units[charmer]!;
  if (by.alive) updateCharmedAI(world, unit, by);
}

type Act = "target" | "follow" | "chase" | "cast" | "none";
function note(world: World, unit: Unit, act: Act, target: Unit | null, asked?: { slot: CharmSlot; spell: number }): void {
  emit(world, { e: "charmAi", unit: unit.id, act, target: target?.id ?? null, ...(asked ? { slot: asked.slot, spell: asked.spell } : {}) });
}

/** HasSpellCooldown (the spell's own cooldown entry). */
const onCooldown = (state: CasterState, id: number, at: number): boolean => (state.cooldowns[id] ?? 0) > at;

/**
 * Player::UpdateCharmedAI (PU l.1977–2194) with a creature charmer, on the unit's own random stream [Fable, 7 Dec 2026, Q2]. Each spell is
 * CastSpell(…, false), a request through the runner (cost, cast time, cooldowns and refusals as any cast; runner.ts requestCast), but the
 * immunity, CastSpell(this, id, true), triggered at once. One `charmAi` event per thing done (stream.ts).
 */
function updateCharmedAI(world: World, unit: Unit, charmer: Unit): void {
  // PU l.1986–2003, the kill when an evading creature's charm is permanent: not built; Lana'thel's Uncontrollable Frenzy, with Lana'thel
  // [Fable, Q10]. Deathwhisper's Dominate Mind has a duration.
  if (charmer.kind === "player") throw new Error(`${unit.name}: a player charmer's branch (PU l.2018–2040) is not built`);
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name}: charmed but not a caster (enableCaster)`);
  // Under a stun, confuse or fear nothing below runs [I]: the server's casts there fail (Spell::CheckCasterAuras) and its moves wait.
  if (isControlled(unit)) { note(world, unit, "none", null); return; }
  const at = world.time;
  const rng = unitRng(world, unit);
  const victim = state.melee.target === null ? null : world.units[state.melee.target] ?? null;
  // SetInFront (PU l.2005–2007).
  if (victim) unit.facing = angleTo(unit.pos, victim.pos);
  if (state.casting) { note(world, unit, "none", victim); return; }
  if (!unit.cls || !unit.role) throw new Error(`${unit.name}: charmed without a class and role (its charm table is by both)`);
  const mages = MAGES.has(unit.cls);
  const slots = charmRowOf(`${unit.cls}:${unit.role}`).slots;
  const ask = (slot: CharmSlot, target: Unit): boolean => {
    const id = slots[slot];
    if (!id || onCooldown(state, id, at)) return false;
    requestCast(unit, { spell: id, target: target.id }, at);
    note(world, unit, "cast", target, { slot, spell: id });
    return true;
  };

  // PU l.2042–2073: no victim or not a valid attack target (IsValidAttackTarget: alive and hostile, friendly.ts isEnemyOf).
  if (!victim || !victim.alive || !isEnemyOf(world, unit, victim)) {
    const target = selectCharmedAIGroupTarget(world, unit, TARGET_SEARCH) ?? selectNearbyTarget(world, unit, TARGET_SEARCH, victim, rng);
    if (!target) {
      follow(unit, charmer, PET_FOLLOW_DIST, PET_FOLLOW_ANGLE);
      note(world, unit, "follow", charmer);
      return;
    }
    chase(unit, target, undefined, mages ? 15 : 4);
    startAttack(unit, target.id, at, { charm: true });
    unit.ai.charmAi = { victim: target.id } satisfies CharmAiState;
    note(world, unit, "target", target);
    return;
  }

  const distance = charmDistance(unit, victim);
  const rnd = range(rng, 0, 1); // drawn before every branch (PU l.2076)
  const [instant, high]: [CharmSlot, CharmSlot] = rnd ? ["instant2", "cast2"] : ["instant1", "cast1"];
  if (mages) {
    // GetPower(POWER_MANA) * 100 / GetMaxPower(POWER_MANA), uint32 (PU l.2080–2084).
    if (!unit.maxPower) throw new Error(`${unit.name}: a Mages-mask class without maximum mana`);
    if (Math.trunc((unit.power ?? 0) * 100 / unit.maxPower) < 10) { chase(unit, victim, undefined, 4); note(world, unit, "chase", victim); return; }
    if (distance <= 3) {
      if (range(rng, 0, 1)) {
        // PU l.2088–2100: stun, else root or fear, else the immunity at itself, triggered.
        if (ask("stun", victim) || ask("rootOrFear", victim)) return;
        const immunity = slots.immunity;
        if (immunity && !onCooldown(state, immunity, at)) {
          castTriggered(world, unit, unit, immunity, at);
          note(world, unit, "cast", unit, { slot: "immunity", spell: immunity });
          return;
        }
      } else if (range(rng, 0, 1) === 0 ? ask(instant, victim) : ask("dot", victim)) return; // PU l.2102–2122
    } else {
      const k = range(rng, 0, 2); // PU l.2125–2152
      if (k === 0 ? ask(high, victim) : k === 1 ? ask(instant, victim) : ask("dot", victim)) return;
    }
    note(world, unit, "none", victim);
    return;
  }
  // Melee (PU l.2155–2191): beyond 10 yd a 2 yd chase and the charge, else the fast run at itself.
  let chased = false;
  if (distance > 10) {
    chase(unit, victim, undefined, 2);
    chased = true;
    if (!ask("charge", victim) && !ask("fastRun", unit)) note(world, unit, "chase", victim);
  }
  // `if (HasUnitState(UNIT_STATE_CASTING)) return` (PU l.2167–2168): the state before this decision's requests, which the runner starts
  // later; every charge and fast-run spell of the five tables is instant (Task 3), so the server's check reads the same [I].
  if (state.casting) return;
  const k = range(rng, 0, 2);
  if (k === 0 ? ask(instant, victim) : k === 1 ? ask(high, victim) : ask("dot", victim)) return;
  if (!chased) note(world, unit, "none", victim);
}

/**
 * Player::SelectCharmedAIGroupTarget (PU l.2196–2220): each group member but itself, in group order (the raid's players by unit id: the
 * scenario makes them in raid order), within `d` (IsWithinDistInMap), hostile and a valid attack target (isEnemyOf, alive); line of sight not
 * built (as every target here, casters.ts); the nearest by GetDistanceOrder (O l.1446–1466: squared 3D centre distance, strictly less, so the
 * first in group order wins a tie).
 */
export function selectCharmedAIGroupTarget(world: World, unit: Unit, d: number): Unit | null {
  let best: Unit | null = null, bestSq = Infinity;
  for (const m of inWorld(world)) {
    if (m.kind !== "player" || m === unit || !m.alive || !withinDist(unit, m, d) || !isEnemyOf(world, unit, m)) continue;
    const sq = dist3(unit.pos, unit.z, m.pos, m.z) ** 2;
    if (best === null || sq < bestSq) { best = m; bestSq = sq; }
  }
  return best;
}

/**
 * Unit::SelectNearbyTarget (U l.13059–13092): every living unfriendly unit within `d` (AnyUnfriendlyUnitInObjectRangeCheck, both sizes)
 * that is a valid attack target (isEnemyOf), minus the current victim; a uniform pick on the unit's stream (SelectRandomContainerElement)
 * of the list in unit id order [I]; none when empty.
 */
export function selectNearbyTarget(world: World, unit: Unit, d: number, victim: Unit | null, rng: ReturnType<typeof unitRng>): Unit | null {
  const list = inWorld(world).filter((u) => u !== unit && u !== victim && u.alive && withinDist(unit, u, d) && isEnemyOf(world, unit, u))
    .sort((a, b) => a.id - b.id);
  return list.length ? pick(rng, list) : null;
}

/** SPELLFAMILY_PALADIN (SharedDefines.h): LoadSpellSpecific gives SEAL in its paladin branch only (SI l.2187–2207). */
const FAMILY_PALADIN = 10;
const isSeal = (id: number): boolean => { const r = recordOf(id); return !!r && r.family === FAMILY_PALADIN && spellSpecificOf({ id, ...r }) === SPELL_SPECIFIC.SEAL; };
// A seal cast on a paladin whose sheet holds another as its self buff (the protection paladin's Seal of Vengeance, SPECS self; 17 Dec 2026):
// Unit::_AddAura's _RemoveNoStackAurasDueToAura (U l.4483, l.4731–4752) removes every owned aura the new one cannot stack with, and two seals
// are exclusive by their spell specific (Aura::CanStackWith → SpellInfo::IsAuraExclusiveBySpecificWith SI l.1406–1447; spellSpecific.ts
// exclusiveBySpecific). The sheet's seal is no runner aura, so the sheet is remade without it (`without`), as a charm takes a form. The
// runner's stacking (stacking.ts) removes a held seal. The server removes before the new aura's apply; the sheet goes at its apply
// (auraHooks.changed), before anything reads the seal again.
auraHooks.on((world, unit, aura, applied, at) => {
  if (!applied || aura.source !== unit.id || !unit.sheet || aura.since === undefined || !isSeal(aura.spell)) return;
  const old = unit.sheet.auras.filter((id) => id !== aura.spell && isSeal(id));
  if (!old.length) return;
  swapSheet(world, unit, { ...unit.sheet.input, without: [...(unit.sheet.input.without ?? []), ...old] }, at);
});
