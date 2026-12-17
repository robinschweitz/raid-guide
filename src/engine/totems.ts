// The shaman's totems (17 Dec 2026), the totem layer of the generic summons (summons.ts): AzerothCore's Totem (Totem.cpp "TT" below) and
// TotemAI (TotemAI.cpp "TA"). summons.ts makes the unit (kind "totem") in its owner's totem slot, replacing the slot's old totem
// (TempSummon::InitStats TemporarySummon.cpp l.232–244), at the summoning effect's corner of the caster (SelectImplicitCasterDestTargets),
// and unsummons it when its duration runs out. This layer adds:
// - Totem::InitStats and Spell::EffectSummonType's totem case: the owner's level (TT l.77), health the effect's value, Mana Tide Totem 16190
//   10 % of the owner's maximum health (SE l.2546–2555); a totem whose m_spells[0] has a cast time is active (TT l.80–83);
// - Totem::InitSummon (TT l.88–111): a passive totem casts m_spells[0] at itself, and every totem m_spells[1]. Their kinds:
//   - an area buff (every effect APPLY_AREA_AURA_RAID 65 or _PARTY 35 of a raid buff aura type, providers.ts BUFF_AURAS: Strength of Earth,
//     Stoneskin, Windfury, Wrath of Air, Flametongue, Mana Spring, Totem of Wrath's spell power): a provision of the raid buff system
//     (raidBuffs.ts) owned by the totem, so that S5's stack rules decide what each member receives (Horn of Winter against Strength of
//     Earth, Totem of Wrath against Flametongue and Demonic Pact), mapped every 500 ms like every area aura (UnitAura::FillTargetMap SA
//     l.2926–2985; the totem's group is its owner's, friendly.ts) with the amounts the owner's spell mods give (castAmounts: the totem's
//     spell-mod owner is the owner, U l.12636–12650: Enhancing Totems, Improved Windfury Totem, Restorative Totems' Mana Spring);
//   - a periodic trigger on the totem (Magma 58736, Mana Tide 16191, Healing Stream 58765): the aura applied to the totem itself, whose ticks
//     the runner casts from the totem (cast.ts tick: HandlePeriodicTriggerSpellAuraTick SAE l.6248–6267);
//   - an enemy area aura (APPLY_AREA_AURA_ENEMY 129: Totem of Wrath's 30708): mapped by this file every 500 ms (UPDATE_TARGET_MAP_INTERVAL,
//     SA l.45), on the attackable living units within the radius (AnyAoETargetUnitInObjectRangeCheck through FillTargetMap SA l.2976–2981;
//     IsWithinDistInMap: 3D, both combat reaches, strictly below), refused where it cannot stack (SA l.709–722);
// - Totem::Update (TT l.34–53): unsummoned when the owner is gone or dead;
// - TotemAI::UpdateAI (TA l.63–127) of an active totem (Searing Totem): its victim kept while attackable and within the spell's hostile range,
//   else the nearest attackable unit within it; then m_spells[0] cast at it;
// - Totem::UnSummon (TT l.130–180): its provisions go, so the owner and the group lose its auras at the next map (RemoveAurasDueToSpell).
// The raid's buffs: a totem's buffs were never abstract raid buffs (providers.ts: a shaman's providers are Elemental Oath 51470 and
// Unleashed Rage 30809, its totems the provider table's notBuilt), so a real totem counts once; a runner's kit totems leave the notBuilt
// list (raidBuffs.ts missingProvisions), a model shaman's stay there.
// [I] Not built: a totem taking damage or dying of it (no boss targets one: totems are not in the raid's ally or enemy lists, friendly.ts),
// its being drawn (no unit definition, training/unitObject.ts), Totemic Recall and Call of the Elements, TotemAI's fallback to the owner's
// attacker (getAttackerForHelper, TA l.106–109), an active totem's cast as a cast (its cast time is waited for, then the spell goes as a
// triggered cast), the Fire Elemental Totem's delayed spell (TT l.92–98).

import type { Unit, World } from "./types.ts";
import { inWorld } from "./world.ts";
import { registerSummonKind, unsummon, summonStateOf } from "./summons.ts";
import { spellInfo, AURA_EFFECTS, type EffectData, type SpellInfo } from "./spells/data.ts";
import { BUFF_AURAS } from "./character/providers.ts";
import { castAmounts } from "./character/sheet.ts";
import { applyAura } from "./spells/auras.ts";
import { castTriggered } from "./spells/cast.ts";
import { calcValue } from "./spells/damage.ts";
import { pctOfMaxHealth } from "./spells/heal.ts";
import { isEnemyOf } from "./spells/friendly.ts";
import { isImmuneToSpell } from "./spells/immunity.ts";
import { canStackWith } from "./spells/stacking.ts";
import { pointDistSq } from "./spells/area.ts";
import { removeAuraEntry } from "./combat.ts";
import { unitRng } from "./rng.ts";
import { AURA } from "./spells/mods.ts";
import { UPDATE_TARGET_MAP_INTERVAL } from "./spells/areaAura.ts";
import type { RaidProvision } from "./raidBuffs.ts";
import { summonCreatureOf, type SummonCreatureData } from "./spells/summonData.ts";

const f = Math.fround;
/** Mana Tide Totem (SE l.2548): its health is 10 % of the owner's. */
export const MANA_TIDE_TOTEM = 16190;
/** SPELL_EFFECT_APPLY_AREA_AURA_PARTY 35, _RAID 65, _ENEMY 129 (SharedDefines.h). */
const AREA_PARTY = 35, AREA_RAID = 65, AREA_ENEMY = 129;

/** A totem's own state (Unit.ai.totem): active (TOTEM_ACTIVE), its enemy area auras and their next map, an active totem's victim and cast end. */
interface TotemState { active: boolean; enemy: { spell: number; radius: number }[]; mapAt: number; victim?: number; castEnds?: number }
const totemStateOf = (unit: Unit): TotemState => {
  const s = unit.ai.totem as TotemState | undefined;
  if (!s) throw new Error(`${unit.name}: not a totem`);
  return s;
};

/** IsWithinDistInMap (O l.1261–1293, l.1386–1389): 3D, both combat reaches, strictly below. */
function withinDistInMap(a: Unit, b: Unit, range: number): boolean {
  const max = f(f(f(range) + f(a.combatReach)) + f(b.combatReach));
  const from = { x: a.pos.x, y: a.pos.y, ...(a.z !== undefined ? { z: a.z } : {}) };
  return pointDistSq(from, b.pos, b.z, `${a.name} and ${b.name}`) < f(max * max);
}

/** The raid buff provision a totem's area buff spell gives, or null when the spell is not one (every effect 65 or 35 of a buff aura). */
function areaBuffOf(info: SpellInfo): { reach: "raid" | "party"; effects: EffectData[] } | null {
  const effects = info.effects;
  if (!effects.length || !effects.every((e) => (e.effect === AREA_RAID || e.effect === AREA_PARTY) && BUFF_AURAS.has(e.aura))) return null;
  const kinds = new Set(effects.map((e) => e.effect));
  if (kinds.size !== 1) throw new Error(`spell ${info.id}: a totem's area buff with raid and party effects is not built`);
  return { reach: effects[0]!.effect === AREA_RAID ? "raid" : "party", effects };
}

/** Totem::InitSummon's CastSpell(this, spell, true) (TT l.92–111) of one of the totem's spells, by its kind (the file's head). */
function castAtItself(world: World, owner: Unit, totem: Unit, summon: SpellInfo, id: number, at: number): void {
  const info = spellInfo(id);
  const buff = areaBuffOf(info);
  if (buff) {
    const b = world.run?.buffs;
    if (!b) throw new Error(`${totem.name}: its area buff ${id} needs the raid buff system (raidBuffs.ts initRaidBuffs; a world without it is not built)`);
    if (!owner.sheet) throw new Error(`${totem.name}: its owner ${owner.name} has no sheet`);
    const p: RaidProvision = { spell: id, via: summon.id, kind: "area", reach: buff.reach, effects: buff.effects.map((e) => ({ i: e.i, radius: e.radius })), duration: -1,
      source: "trainer", script: "Totem::InitSummon (Totem.cpp l.88–111): src/engine/totems.ts", owner: totem.id, amounts: castAmounts(owner.sheet, id), fixed: false };
    b.provisions.push(p);
    b.dirty = true;
    return;
  }
  if (info.effects.length && info.effects.every((e) => e.effect === AREA_ENEMY && e.target === 1 && e.targetB === 0)) {
    const radius = info.effects[0]!.radius;
    if (info.effects.some((e) => e.radius !== radius)) throw new Error(`spell ${id}: an enemy area aura with effects of different radii is not built`);
    const s = totemStateOf(totem);
    s.enemy.push({ spell: id, radius });
    s.mapAt = at;
    return;
  }
  if (info.effects.length && info.effects.every((e) => AURA_EFFECTS.has(e.effect) && e.effect !== AREA_ENEMY && e.aura === AURA.PERIODIC_TRIGGER_SPELL && e.target === 1)) {
    applyAura(world, totem, totem, info, at, unitRng(world, totem));
    return;
  }
  throw new Error(`${totem.name}: its spell ${id} is of a kind a totem's passive cast does not build (src/engine/totems.ts)`);
}

registerSummonKind("totem", {
  health(world: World, owner: Unit, spell: SpellInfo, e: EffectData): number {
    if (owner.kind !== "player") throw new Error(`${owner.name}: a totem of a ${owner.kind} is not built`);
    // SE l.2546–2555: Mana Tide Totem's health 10 % of the owner's maximum, else the effect's value (damage, the caster's CalculateDamage).
    return spell.id === MANA_TIDE_TOTEM ? pctOfMaxHealth(owner, 10) : calcValue(owner, spell, e.i, unitRng(world, owner));
  },
  init(world: World, owner: Unit, totem: Unit, spell: SpellInfo, _e: EffectData, creature: SummonCreatureData, at: number): void {
    if (creature.spells.length > 2) throw new Error(`${totem.name}: a totem with ${creature.spells.length} spells (Totem::InitSummon casts two) is not built`);
    const first = creature.spells[0];
    // TT l.80–83: a totem whose GetSpell() has a cast time is TOTEM_ACTIVE (TotemAI casts it), else passive (InitSummon casts it).
    const active = first !== undefined && spellInfo(first).cast.castTime > 0;
    totem.ai.totem = { active, enemy: [], mapAt: Infinity } satisfies TotemState;
    if (first !== undefined && !active) castAtItself(world, owner, totem, spell, first, at);
    if (creature.spells[1] !== undefined) castAtItself(world, owner, totem, spell, creature.spells[1], at);
  },
  update(world: World, totem: Unit, at: number): void {
    // Totem::Update (TT l.34–48): no owner, or a dead one, unsummons the totem.
    const owner = totem.owner === undefined ? undefined : world.units[totem.owner];
    if (!owner || !world.present.includes(owner.id) || !owner.alive) { unsummon(world, totem, at); return; }
    const s = totemStateOf(totem);
    if (s.enemy.length && at >= s.mapAt) mapEnemyAuras(world, totem, s, at);
    if (s.active) updateActive(world, totem, s, at);
  },
  unsummon(world: World, totem: Unit): void {
    // Totem::UnSummon (TT l.140–175): its auras go from the owner and the group: its provisions leave the raid buff system.
    const b = world.run?.buffs;
    if (!b) return;
    const before = b.provisions.length;
    b.provisions = b.provisions.filter((p) => p.owner !== totem.id);
    if (b.provisions.length !== before) b.dirty = true;
  },
});

/** The enemy area auras' map (the file's head): applications on and off, the next map 500 ms on. */
function mapEnemyAuras(world: World, totem: Unit, s: TotemState, at: number): void {
  s.mapAt = at + UPDATE_TARGET_MAP_INTERVAL;
  for (const { spell, radius } of s.enemy) {
    const info = spellInfo(spell);
    for (const u of inWorld(world)) {
      if (u === totem) continue;
      const held = u.auras.find((a) => a.spell === spell && a.area === totem.id);
      const inside = u.alive && isEnemyOf(world, totem, u) && withinDistInMap(totem, u, radius);
      if (held && !inside) { removeAuraEntry(world, u, held, "default", at); continue; }
      if (!inside || held || isImmuneToSpell(world, u, info, totem)) continue;
      // Aura::UpdateTargetMap's refusal (SA l.709–722): an application that cannot stack with one the unit holds is not made.
      if (u.auras.some((a) => a.since !== undefined && !canStackWith({ spell, caster: totem.id, area: true }, { spell: a.spell, caster: a.source, area: a.area !== undefined }))) continue;
      const aura = applyAura(world, totem, u, info, at, unitRng(world, totem));
      aura.until = Infinity;
      aura.area = totem.id;
    }
  }
}

/** TotemAI::UpdateAI (TA l.63–127) of an active totem, as the file's head says. */
function updateActive(world: World, totem: Unit, s: TotemState, at: number): void {
  const id = spellOfActive(totem);
  const info = spellInfo(id);
  if (s.castEnds !== undefined) {
    const victim = s.victim === undefined ? undefined : world.units[s.victim];
    // TA l.72–83: a cast under way stops when its victim is gone or dead.
    if (!victim || !victim.alive || !world.present.includes(victim.id)) { delete s.castEnds; return; }
    if (at < s.castEnds) return;
    delete s.castEnds;
    castTriggered(world, totem, victim, id, at);
    return;
  }
  const range = info.cast.range;
  const fits = (u: Unit): boolean => u !== totem && u.alive && world.present.includes(u.id) && isEnemyOf(world, totem, u) && withinDistInMap(totem, u, range);
  let victim = s.victim === undefined ? undefined : world.units[s.victim];
  if (!victim || !fits(victim)) {
    // NearestAttackableUnitInObjectRangeCheck (GridNotifiers.h): the nearest attackable unit within the range.
    victim = undefined;
    let best = Infinity;
    for (const u of inWorld(world)) {
      if (!fits(u)) continue;
      const d = pointDistSq({ x: totem.pos.x, y: totem.pos.y, ...(totem.z !== undefined ? { z: totem.z } : {}) }, u.pos, u.z, `${totem.name} and ${u.name}`);
      if (d < best) { best = d; victim = u; }
    }
  }
  if (!victim) { delete s.victim; return; }
  s.victim = victim.id;
  totem.facing = Math.atan2(victim.pos.y - totem.pos.y, victim.pos.x - totem.pos.x);
  s.castEnds = at + info.cast.castTime;
}

/** An active totem's m_spells[0] (Totem::GetSpell). */
function spellOfActive(totem: Unit): number {
  const state = summonStateOf(totem);
  const id = state === undefined ? undefined : summonCreatureOf(state.entry).spells[0];
  if (id === undefined) throw new Error(`${totem.name}: an active totem without its spell`);
  return id;
}
