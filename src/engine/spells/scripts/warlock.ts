import { auraScripts, spellScripts } from "../hooks.ts";
import { castTriggered, nearTeleport, removeObject } from "../cast.ts";
import { calcValue, damageDone } from "../damage.ts";
import { recordOf, spellInfo } from "../data.ts";
import { dist3 } from "../../geometry.ts";
import { unitRng } from "../../rng.ts";
import { auraEffectsOf } from "../mods.ts";
import { SCRIPT_CASTS, SCRIPT_ITEMS } from "./casts.ts";
import { addItem, canStore } from "../items.ts";
import { removeAuraEntry } from "../../combat.ts";
import { hasMechanic, MECHANIC_SNARE } from "./common.ts";
import type { Unit, World } from "../../types.ts";
import { auraDurations, recalculateEffect, refreshDuration } from "../auras.ts";
import { isHonorOrXPTarget } from "../procs.ts";
import { rollChance } from "../rolls.ts";
import { petOf } from "../../pet.ts";

// spell_warlock.cpp:769–807, 1389–1407, 1467–1486. Proc eligibility and chance come from spell_proc.
for (const [name, trigger] of [["spell_warl_nightfall", 17941], ["spell_warl_glyph_of_life_tap", 63321]] as const) {
  auraScripts[name] = { casts: SCRIPT_CASTS[name], prevents: [0], effectProc: { 0: c => {
    castTriggered(c.world, c.holder, c.holder, trigger, c.ev.at);
    return "prevent";
  } } };
}
auraScripts.spell_warl_siphon_life = { casts: SCRIPT_CASTS.spell_warl_siphon_life, prevents: [0],
  checkProc: c => c.holder.alive && (c.ev.damage ?? 0) > 0,
  effectProc: { 0: c => {
    const base = Math.trunc(c.ev.damage! * c.amount(0) / 100);
    const glyph = auraEffectsOf(c.holder).find(e => e.spell === 56216 && e.i === 0)?.amount ?? 0;
    castTriggered(c.world, c.holder, c.holder, 63106, c.ev.at, { amounts: { 0: base + Math.trunc(base * glyph / 100) } });
    return "prevent";
  } },
};

// spell_warlock.cpp:673–691. Refresh only the caster's Corruption. RefreshTimersWithMods
// updates duration and amplitude without starting the current tick over; the crit snapshot stays.
spellScripts.spell_warl_everlasting_affliction = { casts: [], effectHitTarget: { 0: (world, caster, target, _spell, _value, at) => {
  const aura = target.auras.find(a => a.source === caster.id && a.spell === 47813);
  if (!aura) return;
  aura.max = auraDurations(caster, spellInfo(aura.spell)).max;
  refreshDuration(world, target, aura, at);
  recalculateEffect(world, target, aura, 0, at, true);
} } };

// spell_warlock.cpp:743–766, 1142–1164. Max-rank Shadow Ward has no downranking penalty.
auraScripts.spell_warl_shadow_ward = { casts: [], calcAmount: { 0: c => c.amount + Math.trunc(Math.fround(Math.fround(0.8068) * (c.caster.sheet?.spellPower ?? 0))) } };
spellScripts.spell_warl_soulshatter = { casts: SCRIPT_CASTS.spell_warl_soulshatter,
  effectHitTarget: { 0: (world, caster, target, _spell, _value, at) => {
    if ((target.threat[caster.id] ?? 0) > 0) castTriggered(world, caster, target, 32835, at);
    return "prevent";
  } },
};

// spell_warlock.cpp:1529–1592. Remove before the explosion, so it cannot proc its own seed again.
function detonate(world: World, holder: Unit, caster: Unit, at: number): void {
  castTriggered(world, holder, holder, 37826, at);
  castTriggered(world, caster, holder, 47834, at);
}
auraScripts.spell_warl_seed_of_corruption_dummy = {
  casts: SCRIPT_CASTS.spell_warl_seed_of_corruption_dummy, prevents: [1],
  calcAmount: { 1: c => damageDone(c.world, c.caster, c.holder, spellInfo(c.spell), c.i, c.amount, "direct") },
  effectProc: { 1: c => {
    if (c.ev.damage && c.held?.amounts) {
      const left = c.amount(1) - c.ev.damage;
      c.held.amounts[1] = left;
      if (left <= 0 || c.holder.hp - c.ev.damage < Math.trunc(c.holder.maxHp / 100)) {
        removeAuraEntry(c.world, c.holder, c.held, "default", c.ev.at);
        detonate(c.world, c.holder, c.caster, c.ev.at);
      }
    }
    return "prevent";
  } },
  afterRemove: { 0: (world, holder, aura, mode, at) => {
    const caster = world.units[aura.source];
    if (mode === "death" && caster) detonate(world, holder, caster, at);
  } },
};
// The training engine has no terrain line-of-sight filter between the burst and nearby adds.
spellScripts.spell_warl_seed_of_corruption_damage = { casts: [] };

// Drain Soul: the damage channel is the periodic effect. The training roster has no shard inventory.
// The Affliction premade has no Improved Drain Soul mana talent; the on-kill hook prevents the default trigger.
auraScripts.spell_warl_drain_soul = { casts: [], prevents: [2],
  checkProc: c => !!c.ev.target?.auras.some(a => a.spell === 47855 && a.source === c.caster.id),
  effectProc: { 2: () => "prevent" },
};

// spell_warlock.cpp:996–1034. Each caster's Haunt stores its own return heal.
spellScripts.spell_warl_haunt = { casts: SCRIPT_CASTS.spell_warl_haunt, afterHit(_world, caster, target, spell, _ctx, _at, damage) {
  const aura = target.auras.find(a => a.source === caster.id && a.spell === spell.id);
  if (aura?.amounts) aura.amounts[1] = Math.trunc((aura.amounts[1] ?? 0) * damage / 100);
} };
auraScripts.spell_warl_haunt = { casts: SCRIPT_CASTS.spell_warl_haunt,
  afterRemove: { 1: (world, holder, aura, _mode, at) => {
    const caster = world.units[aura.source];
    if (caster) castTriggered(world, holder, caster, 48210, at, { amounts: { 0: aura.amounts?.[1] ?? 0 }, originalCaster: caster.id });
  } },
};

// spell_warlock.cpp:1038–1062. The backlash is based on the effect value, not its buffed tick.
auraScripts.spell_warl_unstable_affliction = {
  casts: SCRIPT_CASTS.spell_warl_unstable_affliction,
  afterDispel(world, _holder, aura, _removed, at, dispeller) {
    const caster = world.units[aura.source];
    if (caster) castTriggered(world, caster, dispeller, 31117, at, { amounts: { 0: 9 * calcValue(caster, spellInfo(aura.spell), 0, unitRng(world, caster)) } });
  },
};

// spell_warlock.cpp:811–879. At level 80 the trained rank gets its full shadow spell power bonus.
spellScripts.spell_warl_life_tap = {
  casts: SCRIPT_CASTS.spell_warl_life_tap,
  checkCast: (world, caster, _target, spell) => caster.hp > calcValue(caster, spell, 0, unitRng(world, caster)) ? null : { refusal: "health", result: "SPELL_FAILED_FIZZLE" },
  effectHitTarget: { 0: (world, caster, target, _spell, cost, at) => {
    target.hp -= cost;
    const bonus = auraEffectsOf(caster).find(e => e.i === 0 && (e.spell === 18182 || e.spell === 18183))?.amount ?? 0;
    const mana = Math.round(cost + caster.sheet!.spellPower / 2);
    castTriggered(world, caster, target, 31818, at, { amounts: { 0: mana + Math.trunc(mana * bonus / 100) } });
    return "prevent";
  } },
};

// spell_warlock.cpp:1324–1360. Snapshot before changing the first tick of this application.
auraScripts["spell_warl_curse_of_agony"] = {
  casts: [],
  updatePeriodic: { 0: ({ p }) => {
    const base = p.baseTickAmount ??= p.amount;
    switch (p.tick) {
      case 1: p.amount = Math.trunc(base / 2); break;
      case 5: p.amount = base; break;
      case 9: p.amount = Math.trunc((base + 1) * 3 / 2); break;
      case 13: p.amount = base * 2; break;
    }
  } },
};

// spell_warlock.cpp:602–670. The Fel Healthstone of Create Healthstone's rank 8 (47878, the kit's; another rank is not exported), by the
// caster's Improved Healthstone (the warlock dummy aura of icon 284: 18692 rank 1, 18693 rank 2). CheckCast: room for the plain one
// (CanStoreNewItem of iTypes[rank − 1][0]: the shared ItemLimitCategory refuses any second healthstone).
const FEL_HEALTHSTONES = SCRIPT_ITEMS.spell_warl_create_healthstone!;
spellScripts.spell_warl_create_healthstone = {
  casts: [],
  checkCast: (_world, caster, _explicit, spell) => {
    if (spell.id !== 47878) throw new Error(`spell ${spell.id}: Create Healthstone below rank 8 is not exported (spell_warl_create_healthstone)`);
    return caster.kind !== "player" || canStore(caster, FEL_HEALTHSTONES[0]!, 1) ? null : { refusal: "items", result: "SPELL_FAILED_TOO_MANY_OF_ITEM" };
  },
  effectHitTarget: { 0: (_world, _caster, target) => {
    if (target.kind !== "player") return;
    const improved = auraEffectsOf(target).find(e => e.i === 0 && (e.spell === 18692 || e.spell === 18693))?.spell;
    addItem(target, FEL_HEALTHSTONES[improved === 18693 ? 2 : improved === 18692 ? 1 : 0]!, 1);
  } },
};

// spell_warlock.cpp:883–926 (48018 Demonic Circle: Summon). The summon's aura removes the circle and the cast permission with it (HandleRemove:
// our remove modes hold no REAPPLY, a refresh removes nothing); its one-second PERIODIC_DUMMY tick gives the permission 62388 within the
// teleport's friendly maximum range of the circle and takes it beyond (HandleDummyTick). IsWithinDist (Object.cpp _IsWithinDist, 3D) adds
// both object sizes: the player's combat reach and the object's DEFAULT_WORLD_OBJECT_SIZE.
const CIRCLE_SUMMON = 48018, CIRCLE_ALLOW_CAST = 62388, CIRCLE_TELEPORT = 48020;
/** DEFAULT_WORLD_OBJECT_SIZE (ObjectDefines.h l.44): a game object's size at scale 1. */
const OBJECT_SIZE = 0.388999998569489;
const circleOf = (unit: Unit) => unit.objects?.find((o) => o.spell === CIRCLE_SUMMON);
auraScripts.spell_warl_demonic_circle_summon = {
  casts: SCRIPT_CASTS.spell_warl_demonic_circle_summon,
  afterRemove: { 0: (world, holder, _aura, _mode, at) => {
    for (const o of (holder.objects ?? []).filter((x) => x.spell === CIRCLE_SUMMON)) removeObject(world, holder, o);
    for (const a of holder.auras.filter((x) => x.spell === CIRCLE_ALLOW_CAST)) removeAuraEntry(world, holder, a, "default", at);
  } },
  effectPeriodic: { 0: (c) => {
    const circle = circleOf(c.holder);
    if (!circle) return;
    const teleport = spellInfo(CIRCLE_TELEPORT).cast;
    const within = dist3(c.holder.pos, c.holder.z, circle.pos, circle.z) <= Math.max(teleport.range, teleport.rangeFriendly) + c.holder.combatReach + OBJECT_SIZE;
    const allowed = c.holder.auras.find((a) => a.spell === CIRCLE_ALLOW_CAST);
    if (within) { if (!allowed) castTriggered(c.world, c.holder, c.holder, CIRCLE_ALLOW_CAST, c.at); }
    else if (allowed) removeAuraEntry(c.world, c.holder, allowed, "default", c.at);
  } },
};

// spell_warlock.cpp:929–955 (48020 Demonic Circle: Teleport). At the MECHANIC_IMMUNITY effect's apply: NearTeleportTo the circle's place and
// orientation, then RemoveAurasWithMechanic(1 << MECHANIC_SNARE) (Unit::RemoveAurasWithMechanic: the spell's Mechanic or an effect's,
// GetAllEffectsMechanicMask; AURA_REMOVE_BY_DEFAULT).
auraScripts.spell_warl_demonic_circle_teleport = {
  casts: [],
  afterApply: { 0: (world, holder, _aura, at) => {
    const circle = holder.kind === "player" ? circleOf(holder) : undefined;
    if (!circle) return;
    nearTeleport(world, holder, circle.pos, circle.z, circle.facing);
    for (const a of holder.auras.filter((x) => hasMechanic(x.spell, MECHANIC_SNARE))) removeAuraEntry(world, holder, a, "default", at);
  } },
};

/** WARLOCK_ICON_ID_DEMONIC_PACT (WARL l.100). */
const ICON_DEMONIC_PACT = 3220;
// 53646 Demonic Pact, every demon's family passive (spell_warl_demonic_pact WARL l.1431–1464): CheckProc the actor is a pet (l.1440–1443);
// OnEffectProc 0 PreventDefaultAction (l.1447), then 48090 from the owner's GetDummyAuraEffect(WARLOCK, icon 3220, 0), the talent: an
// owner holding it is not built (an error at the kit check), so without it the proc does nothing.
const holdsDemonicPact = (owner: Unit): boolean => [...(owner.sheet?.auras ?? []), ...owner.auras.map((a) => a.spell)].some((id) => {
  const r = recordOf(id);
  return r?.family === 5 && r.icon === ICON_DEMONIC_PACT && r.effects.some((e) => e.i === 0 && e.aura === 4);
});
auraScripts["spell_warl_demonic_pact"] = {
  casts: SCRIPT_CASTS.spell_warl_demonic_pact,
  prevents: [0],
  checkProc: (c) => c.ev.actor.kind === "pet",
  effectProc: {
    0: (c) => {
      const owner = c.ev.actor.owner === undefined ? undefined : c.world.units[c.ev.actor.owner];
      if (owner && holdsDemonicPact(owner)) throw new Error(`${owner.name}: Demonic Pact's spell power 48090 (WARL l.1449–1455) is not built`);
      return "prevent";
    },
  },
};

// The charm table's warlock spells (17 Dec 2026; a charmed Affliction warlock's Banish 18647, Shadowflame 61290 and Curse of Doom 47867).

// -47897 Shadowflame (spell_warl_shadowflame, WARL l.146–160): OnEffectHitTarget of effect 0 (SCHOOL_DAMAGE) at each hit unit, the caster
// casts the DoT at it, triggered (CastSpell(target, id, true): no original caster or triggering aura): 47960 for rank 1 47897, else 61291.
spellScripts.spell_warl_shadowflame = { casts: SCRIPT_CASTS.spell_warl_shadowflame, effectHitTarget: { 0: (world, caster, target, spell, _value, at) => {
  castTriggered(world, caster, target, spell.id === 47897 ? 47960 : 61291, at);
} } };

// -710 Banish (spell_warl_banish, WARL l.517–542): BeforeHit with SPELL_MISS_IMMUNE removes the caster's own Banish of this id from the
// target (GetAura(GetSpellInfo()->Id, GetCaster()->GetGUID()) → Aura::Remove(), AURA_REMOVE_BY_DEFAULT): a second Banish ends the first.
spellScripts.spell_warl_banish = { casts: SCRIPT_CASTS.spell_warl_banish, beforeHit: (world, caster, target, spell, miss, at) => {
  if (miss !== "immune") return;
  const banished = target.auras.find((a) => a.spell === spell.id && a.source === caster.id);
  if (banished) removeAuraEntry(world, target, banished, "default", at);
} };

// -603 Curse of Doom (spell_warl_curse_of_doom, WARL l.1066–1097): Load needs a player caster (l.1075–1078; a script not loaded runs no hook,
// so an aura of another caster does nothing). AfterEffectRemove of effect 0 (PERIODIC_DAMAGE): a caster gone, nothing (l.1082–1083); only a
// removal by death of an expired aura (l.1085–1087: Aura::IsExpired, !GetDuration(), SpellAuras.h l.140; the runner's last tick at the
// aura's end kills, runner.ts) at an isHonorOrXPTarget holder casts the Doomguard 18662 (l.1089–1090). The summon is not built: an error
// in exactly that case, never skipped.
auraScripts.spell_warl_curse_of_doom = { casts: SCRIPT_CASTS.spell_warl_curse_of_doom, afterRemove: { 0: (world, holder, aura, mode, at) => {
  const caster = world.units[aura.source];
  if (!caster || caster.kind !== "player") return;
  if (mode !== "death" || aura.until > at) return;
  if (isHonorOrXPTarget(world, caster, holder))
    throw new Error(`${caster.name}: Curse of Doom's Doomguard 18662 at ${holder.name}'s death (spell_warl_curse_of_doom, WARL l.1089–1090) is not built`);
} } };

// -29341 Shadowburn's soul-shard aura (spell_warl_shadowburn, WARL l.1279–1297; the Destruction Warlock, 17 Dec 2026): OnEffectRemove of
// effect 0 (CHANNEL_DEATH_ITEM) prevents the default unless the removal is by death of an isHonorOrXPTarget holder. The default, a Soul Shard
// for the caster (AuraEffect::HandleChannelDeathItem), is not built for any holder (aura 86 is only held, cast.ts AURAS_BUILT; Drain Soul's
// as well): a kill under Shadowburn gives no shard (docs/GAPS.md), so the script has nothing to prevent.
auraScripts.spell_warl_shadowburn = { casts: SCRIPT_CASTS.spell_warl_shadowburn };

// -47230 Fel Synergy (spell_warl_fel_synergy, WARL l.957–993; the Destruction Warlock, 17 Dec 2026): CheckProc (l.966–978) needs damage and a
// pet (GetGuardianPet: Unit.pet, petOf) or a charm (none on a runner warlock); OnEffectProc of effect 0 (DUMMY), the default prevented
// (l.980–986), casts 54181 triggered with base point 0 = CalculatePct(damage, the effect's amount): its HEAL at TARGET_UNIT_PET heals the pet.
const FEL_SYNERGY_HEAL = 54181;
auraScripts.spell_warl_fel_synergy = { casts: SCRIPT_CASTS.spell_warl_fel_synergy, prevents: [0],
  checkProc: c => !!c.ev.damage && petOf(c.world, c.holder) !== null,
  effectProc: { 0: c => {
    castTriggered(c.world, c.holder, null, FEL_SYNERGY_HEAL, c.ev.at, { amounts: { 0: Math.trunc((c.ev.damage ?? 0) * c.amount(0) / 100) } });
    return "prevent";
  } },
};

// -30293 Soul Leech (spell_warl_soul_leech, WARL l.1634–1687; the Destruction Warlock, 17 Dec 2026). OnEffectProc of effect 0 (DUMMY), the
// default prevented: without damage nothing (l.1659–1661); the actor heals himself, 30294 triggered with base point 0 = CalculatePct(damage,
// the amount) (l.1663–1665). Then Improved Soul Leech of the holder (GetAuraEffectOfRankedSpell 54117 effect 1, the holder's own talent):
// its rank's mana for the actor (54300, 59117: ENERGIZE_PCT at TARGET_UNIT_CASTER) and for his pet (54607, 59118: ENERGIZE_PCT at
// TARGET_UNIT_PET), then Replenishment 57669 with effect 1's amount as the chance in percent (roll_chance_i, l.1668–1680).
const SOUL_LEECH_HEAL = 30294, REPLENISHMENT = 57669;
const IMPROVED_SOUL_LEECH: Readonly<Record<number, { self: number; pet: number }>> = { 54117: { self: 54300, pet: 54607 }, 54118: { self: 59117, pet: 59118 } };
auraScripts.spell_warl_soul_leech = { casts: SCRIPT_CASTS.spell_warl_soul_leech, prevents: [0],
  effectProc: { 0: c => {
    if (!c.ev.damage) return "prevent";
    const actor = c.ev.actor;
    castTriggered(c.world, actor, actor, SOUL_LEECH_HEAL, c.ev.at, { amounts: { 0: Math.trunc(c.ev.damage * c.amount(0) / 100) } });
    const improved = auraEffectsOf(c.holder).find(e => IMPROVED_SOUL_LEECH[e.spell] !== undefined && e.i === 1 && e.source === c.holder.id);
    if (!improved) return "prevent";
    const rank = IMPROVED_SOUL_LEECH[improved.spell]!;
    castTriggered(c.world, actor, null, rank.self, c.ev.at);
    // CastSpell at TARGET_UNIT_PET without a pet selects no target (S l.1868–1874): nothing.
    if (petOf(c.world, actor)) castTriggered(c.world, actor, null, rank.pet, c.ev.at);
    if (rollChance(unitRng(c.world, actor), improved.amount)) castTriggered(c.world, actor, actor, REPLENISHMENT, c.ev.at);
    return "prevent";
  } },
};
