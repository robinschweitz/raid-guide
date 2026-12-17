// The raid's buffs and boss debuffs from its composition (stage S5a3–S5a4, docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md):
// each member brings what the provider table (character/providers.ts, tools/character-data.ts) gives its class and role; a runner gives
// its kit's through the runner and the rest through the fixed share (providers.ts FIXED_SHARE). The received set is resolved by
// AzerothCore's stack rules (spells/stacking.ts) and fed to the sheet (character/received.ts). This file: the provisions and the
// resolution (Task 11), the system and the lifetimes (Task 12), the blessings and Sanctuary's companions (Task 15), the debuffs on the
// boss and the kill order's adds (S5a4, Task 18).

import type { Aura, CastHeld, Unit, World } from "./types.ts";
import { emit, inWorld, type System } from "./world.ts";
import { castAmounts } from "./character/sheet.ts";
import { BLESSING, BLESSING_SPELLS, DEFAULT_JUDGEMENT, FIXED_SHARE, FOCUS_MAGIC, HEROISM, INSPIRATION, JUDGEMENT_DEBUFFS, RENEWED_HOPE, RENEWED_HOPE_BUFF, type Provision } from "./character/providers.ts";
import { heroismRules } from "./heroism.ts";
import { focusMagicTargetOf } from "./raidChoices.ts";
import { focusMagicRate, priestRates } from "./modelProcs.ts";
import { dist3 } from "./geometry.ts";
import { planBlessings } from "./blessingPlan.ts";
import { KITS } from "./character/specs.ts";
import { AURA_EFFECTS, deferredOf, firstRankOf, notBuiltOf, providersOf, recordOf } from "./spells/data.ts";
import { casterState } from "./spells/state.ts";
import { POWER } from "./spells/data.ts";
import { canStackWith, checkSpellGroupStackRules, highestExclusive, STACK_RULE } from "./spells/stacking.ts";
import { setReceived, type Received } from "./character/received.ts";
import { inMap, UPDATE_TARGET_MAP_INTERVAL } from "./spells/areaAura.ts";
import { castHooks, castProvisions, provisionHooks } from "./spells/hooks.ts";
import { applyAura, auraDurations, recordMask } from "./spells/auras.ts";
import { hasAttr, isProviderDebuff, spellInfo } from "./spells/data.ts";
import { isImmuneToEffect, isImmuneToSpell } from "./spells/immunity.ts";
import { heldAmount } from "./spells/mods.ts";
import { removeAuraEntry } from "./combat.ts";
import { isAttackable } from "./units.ts";
import { isInRaidWith, isValidAssistTarget } from "./spells/friendly.ts";
import { unitRng } from "./rng.ts";
import { bossOf } from "./bosses/index.ts";

export { isProviderDebuff, recordMask };

/**
 * A member's provision in a run: the provider table's entry, its owner, the owner's amounts, whether it is a runner's fixed share; `byCast`:
 * a runner's kit cast whose buff is the provision (hooks.ts castProvisions), whose cast lists his casts write (castProvisionFrom).
 */
export interface RaidProvision extends Provision { owner: number; amounts: Record<number, number>; fixed: boolean; byCast?: true }

/**
 * The raid's provisions in the raid's order (unit id), each member's in the table's order. A runner (a unit with casterState) gives:
 * - its area auras (owned, as a model's);
 * - not its procs and hand-named ones: its runner procs and scripts give them (Improved Scorch through Almaamanar's Scorch);
 * - its cast buffs and debuffs whose `via` its kit casts: none (they are its own casts), but a provision cast's (hooks.ts castProvisions:
 *   Horn of Winter, Fable's decision on S12a1 Task 10, 6 Dec 2026, route (B)), kept as his, not fixed (`byCast`); the others are its fixed
 *   share, each named in FIXED_SHARE (an unnamed one is an error in the data). A fixed share yields to another runner's provision cast of
 *   the same spell, so the raid has one source (spec S12 Q5: Valdris's Horn of Winter while Kalexand casts his).
 * A model member gives all of its provisions. Amounts: each as its owner casts it (castAmounts: its spell mods, a debuff's per-level part).
 * What a member would bring that S5a does not build is not here: missingProvisions.
 * S5b's provisions: each paladin's judgement debuff, a mage's Focus Magic, a model priest's Renewed Hope and Inspiration, a warlock's Fel
 * Intelligence (on since the declared golden steps, docs/superpowers/plans/2026-12-05-raid-buffs-s5b.md Tasks 31 and 32).
 */
export function raidProvisions(world: World): RaidProvision[] {
  const out: RaidProvision[] = [];
  for (const u of inWorld(world)) {
    if (u.kind !== "player" || !u.cls || !u.role || !u.sheet) continue;
    const key = `${u.cls}:${u.role}`;
    const runner = casterState(u) !== undefined;
    for (const p of providersOf(key)) {
      let fixed = false;
      if (runner && p.kind !== "area") {
        if (p.source === "proc" || p.source === "hand") continue;
        if (KITS[key]?.includes(p.via)) {
          if (castProvisions.has(p.via)) out.push({ ...p, effects: p.effects.map((e) => ({ ...e })), owner: u.id, amounts: castAmounts(u.sheet, p.spell), fixed: false, byCast: true });
          continue;
        }
        if (!FIXED_SHARE[key]?.includes(p.spell)) throw new Error(`${u.name}: ${p.spell} is neither cast by its kit nor named in FIXED_SHARE (providers.ts)`);
        if (castProvisions.has(p.via) && inWorld(world).some((o) => o !== u && o.kind === "player" && casterState(o) !== undefined && KITS[`${o.cls}:${o.role}`]?.includes(p.via))) continue;
        fixed = true;
      }
      out.push({ ...p, effects: p.effects.map((e) => ({ ...e })), owner: u.id, amounts: castAmounts(u.sheet, p.spell), fixed });
    }
    // The playbook's judgement [Fable, S5b]: one debuff per model paladin, kept on the boss and the adds as the table's debuffs (keepDebuff).
    // A runner paladin (S6c1, Durgur) has none: his judgement debuff comes from his own judgements, on what he judges, from his first
    // judgement after the pull [Fable, 5 Dec 2026, answer 3], so the provision goes away entirely (no double count).
    if (u.cls === "paladin" && !runner) {
      const j = JUDGEMENT_DEBUFFS[world.playbook?.buffs?.judgements?.[u.name] ?? DEFAULT_JUDGEMENT];
      out.push({ spell: j.debuff, via: j.judgement, kind: "debuff", reach: "enemy", effects: [{ i: 0, radius: 0 }], duration: recordOf(j.debuff)!.cast!.duration,
        source: "hand", script: j.script, owner: u.id, amounts: castAmounts(u.sheet, j.debuff), fixed: false });
    }
    // A mage's Focus Magic (S5b Task 27): a single cast buff on the playbook's target (initRaidBuffs). Almaamanar's kit
    // does not cast it and the provision is the playbook's, so it is no runner's fixed share.
    if (deferredOf(key).some((d) => d.spell === FOCUS_MAGIC)) {
      out.push({ spell: FOCUS_MAGIC, via: FOCUS_MAGIC, kind: "cast", reach: "raid", effects: [{ i: 0, radius: 0 }], duration: recordOf(FOCUS_MAGIC)!.cast!.duration,
        source: "hand", script: "spell_mage_focus_magic (MAG l.581–622)", single: true, owner: u.id, amounts: castAmounts(u.sheet, FOCUS_MAGIC), fixed: false });
    }
    // Renewed Hope's raid cast and Inspiration's single one [Fable, 2 Dec 2026; 5 Dec 2026]: from a model priest through modelProcs.ts
    // (priestRates' 15 s renewal, modelHeal's roll), from a runner priest through her real procs 57472 and 15363 (procs.ts defaultProc
    // asks provisionHooks, registered below) [Fable, 6 Dec 2026, S7a2 Q6]. The same provision either way, so byHolderOrder and the S5
    // resolution read it unchanged.
    for (const d of deferredOf(key).filter((x) => x.spell === RENEWED_HOPE_BUFF || x.spell === INSPIRATION)) {
      const rec = recordOf(d.spell)!;
      out.push({ spell: d.spell, via: d.via, kind: "cast", reach: "raid", effects: rec.effects.map((e) => ({ i: e.i, radius: e.radius })), duration: rec.cast!.duration,
        source: "proc", owner: u.id, amounts: castAmounts(u.sheet, d.spell), fixed: false, ...(d.spell === INSPIRATION ? { single: true as const } : {}) });
    }
    // A shaman's Heroism (S5b Task 24): the playbook's heroism rule casts it (heroism.ts), so its offers find the provision. A runner shaman
    // (the human's Elemental starter) keeps it the same way: Heroism is not on her bar, the raid's call stays the playbook's [I].
    if (u.cls === "shaman") {
      const rec = recordOf(HEROISM)!;
      out.push({ spell: HEROISM, via: HEROISM, kind: "cast", reach: "raid", effects: rec.effects.map((e) => ({ i: e.i, radius: e.radius })), duration: rec.cast!.duration,
        source: "hand", script: "spell_sha_heroism (SHA l.881–907): the playbook's heroism rule (heroism.ts)", owner: u.id, amounts: castAmounts(u.sheet, HEROISM), fixed: false });
    }
  }
  return out;
}

/**
 * What the raid's members would bring that S5a does not build (providers' notBuilt: totems, a proc's raid buff, an area debuff), by
 * member [Fable, 2 Dec 2026: the run starts; Task 12 logs each as a `notBuilt` event, Task 14 lists them in the editor and the tool].
 */
export function missingProvisions(world: World): { owner: number; spell: number; why: string }[] {
  // A runner's kit spells are not missing: it casts them (17 Dec 2026, a runner shaman's totems: totems.ts).
  const cast = (u: Unit, spell: number): boolean => casterState(u) !== undefined && (KITS[`${u.cls}:${u.role}`]?.includes(spell) ?? false);
  return inWorld(world).filter((u) => u.kind === "player" && u.cls && u.role)
    .flatMap((u) => notBuiltOf(`${u.cls}:${u.role}`).filter((n) => !cast(u, n.spell)).map((n) => ({ owner: u.id, spell: n.spell, why: n.why })));
}

/** A provision's strength: the sum of its amounts' absolute values (the talents' mods included). */
export const strength = (p: RaidProvision): number => Object.values(p.amounts).reduce((a, x) => a + Math.abs(x), 0);

/**
 * Who of several providers of one spell holds it [Fable, 2 Dec 2026]: a runner's fixed share last, then the strongest application (its
 * amounts after the talents' mods), then the raid's order. For the same cast buff from several providers and for the boss debuffs only.
 */
export function byHolderOrder<T extends { provision: RaidProvision }>(offers: readonly T[]): T[] {
  return [...offers].sort((a, b) => Number(a.provision.fixed) - Number(b.provision.fixed) || strength(b.provision) - strength(a.provision) || a.provision.owner - b.provision.owner);
}

/**
 * One offer to a receiver: a provision, the effects of it that reach the receiver (a bit mask by effect index), the ms its buff arrived
 * (a cast buff's from the cast list; an area application's now, unless held), and its place in the receiver's cast list (ties).
 */
export interface Offer { provision: RaidProvision; mask: number; at: number; seq?: number }

/** The effects of a provision that reach others (a bit mask). */
export const reachMask = (p: Provision): number => p.effects.reduce((m, e) => m | (1 << e.i), 0);
/** Every aura effect of the spell's record (a bit mask): what its owner holds of it. */
const ownPassives = (unit: Unit): number[] => (unit.sheet?.auras ?? []).filter((id) => !unit.received?.some((r) => r.spell === id));
/**
 * Whether an offered aura cannot stack with one of the unit's own passives (the sheet's auras not received): canStackWith is a pure function of
 * the spells, whether the casters are the same and the area flag, so the sheet's auras that refuse an offer are kept per sheet aura list and
 * offer (the engine-speed criterion, 13 Dec 2026: asked for every offer at every resolution, a fortieth of a scenario's time); the offer
 * clashes when one of them is not received.
 */
const passiveClashes = new WeakMap<readonly number[], Map<string, readonly number[]>>();
function ownPassivesOf(unit: Unit): { own: readonly number[]; clashes: (p: Offer["provision"]) => boolean } {
  const auras = unit.sheet?.auras ?? NO_AURAS;
  let memo = passiveClashes.get(auras);
  if (!memo) passiveClashes.set(auras, (memo = new Map()));
  const clash = memo;
  return {
    own: ownPassives(unit),
    clashes: (p) => {
      const key = `${p.spell}:${p.owner === unit.id ? 1 : 0}:${p.kind === "area" ? 1 : 0}`;
      let refusing = clash.get(key);
      if (refusing === undefined) {
        const next = { spell: p.spell, caster: p.owner, area: p.kind === "area" };
        clash.set(key, (refusing = auras.filter((s) => !canStackWith(next, { spell: s, caster: unit.id, area: false }))));
      }
      return refusing.some((s) => !unit.received?.some((r) => r.spell === s));
    },
  };
}
const NO_AURAS: readonly number[] = [];
const isCast = (p: Provision): boolean => p.kind === "cast" || p.kind === "blessing";
/** Cast buffs that do not arrive at the build (initRaidBuffs): their own moment gives them (Heroism: the playbook's rule, heroism.ts). */
const LATER: ReadonlySet<number> = new Set([HEROISM, RENEWED_HOPE_BUFF]);
/** A spell of the chain whose first rank is `first` (a provision's `requires` is a first rank, any rank satisfies it). */
const ofChain = (spell: number, first: number): boolean => firstRankOf(spell) === first;

/**
 * The buffs `unit` holds of those offered, by AzerothCore's stack rules, `current` being what it holds now:
 * - its own passives are there first; an offer of one of them is its own effect (the owner holds its own area aura, SA l.2933–2937);
 * - its own area auras that its sheet does not hold (a cast aura: Trueshot Aura, Devotion Aura) come next and are never refused (SA
 *   l.709–722 spares the owner); an area application they exclude is refused, a cast buff they exclude is not built (an error);
 * - the same cast buff (one rank chain) from several providers: the held one while offered, else the first in holder order (byHolderOrder)
 *   [Fable, 3 Dec 2026]; the others are not offered;
 * - the rest in arrival order (a held one at its `since`, a new one at its offer's `at`; ties by `seq`, then the owner), each against what
 *   is kept (canStackWith, SA l.2061–2213): rule 4 (EXCLUSIVE_HIGHEST) the larger amount (IsHighestExclusiveAuraEffect U l.4367–4411);
 *   any other refusal: an area application is refused, the one there stays (Aura::UpdateTargetMap SA l.709–722); a cast buff, the newer,
 *   replaces the kept one (_RemoveNoStackAurasDueToAura U l.4742–4751); rule 3 refuses nothing (both stay);
 * - a cast buff against an own passive is not built (an error);
 * - a provision that `requires` an aura keeps only with that aura, any rank, from the same owner (spell_pal_improved_devotion_aura_effect
 *   CheckAreaTarget, PAL l.2146–2170: GetAuraOfRankedSpell).
 * The received mask is kept against the record's effects (recordMask): a receiver holds only the effects that reach it.
 */
export function resolveReceived(unit: Unit, offers: readonly Offer[], current: readonly Received[]): Received[] {
  const { own, clashes } = ownPassivesOf(unit);
  const heldOf = (o: Offer) => current.find((r) => r.spell === o.provision.spell && r.from === o.provision.owner);
  // The exception: one holder per cast buff offered by several.
  const chosen: Offer[] = [];
  const byChain = new Map<number, Offer[]>();
  for (const o of offers) {
    if (!isCast(o.provision)) { chosen.push(o); continue; }
    const k = firstRankOf(o.provision.spell);
    byChain.set(k, [...(byChain.get(k) ?? []), o]);
  }
  for (const list of byChain.values()) chosen.push(list.find((o) => heldOf(o)) ?? byHolderOrder(list)[0]!);
  const arrival = (o: Offer) => heldOf(o)?.since ?? o.at;
  // The unit's own area aura (its own cast or form: Ocnan's Trueshot Aura, Durgur's Devotion Aura) is on it first and is never refused:
  // Aura::UpdateTargetMap's refusal spares the owner (SA l.709–722: `aurApp->GetTarget() != GetOwner()`).
  const selfArea = (o: Offer) => o.provision.owner === unit.id && o.provision.kind === "area";
  const ordered = [...chosen].sort((a, b) => Number(selfArea(b)) - Number(selfArea(a)) || arrival(a) - arrival(b) || (a.seq ?? Infinity) - (b.seq ?? Infinity) || a.provision.owner - b.provision.owner);
  const kept: Offer[] = [];
  const amountOf = (o: Offer) => { const i = o.provision.effects[0]!.i; return o.provision.amounts[i] ?? recordOf(o.provision.spell)!.effects.find((e) => e.i === i)!.points; };
  for (const o of ordered) {
    const p = o.provision;
    if (own.includes(p.spell)) continue;
    const next = { spell: p.spell, caster: p.owner, area: p.kind === "area" };
    if (clashes(p)) {
      if (isCast(p)) throw new Error(`${unit.name}: cast buff ${p.spell} from unit ${p.owner} against its own passive is not built`);
      continue;
    }
    let refuse = false;
    for (const k of [...kept]) {
      const kp = k.provision;
      if (canStackWith(next, { spell: kp.spell, caster: kp.owner, area: kp.kind === "area" })) continue;
      if (selfArea(k)) {
        if (isCast(p)) throw new Error(`${unit.name}: cast buff ${p.spell} from unit ${p.owner} against its own area aura ${kp.spell} is not built`);
        refuse = true;
        continue;
      }
      if (checkSpellGroupStackRules(p.spell, kp.spell) === STACK_RULE.EXCLUSIVE_HIGHEST) {
        const r = highestExclusive({ spell: p.spell, amount: amountOf(o), mask: o.mask, maxDuration: p.duration }, { spell: kp.spell, amount: amountOf(k), mask: k.mask, maxDuration: kp.duration });
        if (r === "remove") kept.splice(kept.indexOf(k), 1); else if (r === "refuse") refuse = true;
        continue;
      }
      if (p.kind === "area") refuse = true; else kept.splice(kept.indexOf(k), 1);
    }
    if (!refuse) kept.push(o);
  }
  const result = kept.filter((o) => {
    const req = o.provision.requires;
    if (req === undefined) return true;
    const needs = typeof req === "number" ? [req] : req;
    return needs.some((need) => kept.some((k) => ofChain(k.provision.spell, need) && k.provision.owner === o.provision.owner)
      || (o.provision.owner === unit.id && own.some((s) => ofChain(s, need))));
  });
  return result.map((o) => ({ spell: o.provision.spell, from: o.provision.owner, amounts: { ...o.provision.amounts }, since: arrival(o),
    ...(o.mask !== recordMask(o.provision.spell) ? { mask: o.mask } : {}) }));
}

/**
 * The offers to `u` now: its cast buffs (not run out), and each living owner's area provision with the effects whose radius reaches it
 * (areaAura.ts inMap per effect: UnitAura::FillTargetMap SA l.2926–2985). An owner holds the whole of its own spell (its effects on the
 * caster too, SA l.2933–2937: Abomination's Might's effect 1, Improved Icy Talons' MOD_MELEE_RANGED_HASTE).
 */
function offersTo(world: World, u: Unit): Offer[] {
  const b = world.run!.buffs!;
  if (!u.alive) return [];
  const out: Offer[] = [];
  (b.cast[u.id] ?? []).forEach((r, seq) => {
    const p = b.provisions.find((x) => x.spell === r.spell && x.owner === r.from && isCast(x));
    if (!p) throw new Error(`${u.name}: cast buff ${r.spell} from unit ${r.from} has no provision`);
    out.push({ provision: p, mask: p.owner === u.id ? recordMask(p.spell) : reachMask(p), at: r.at, seq });
  });
  for (const p of b.provisions) {
    if (p.kind !== "area") continue;
    const owner = world.units[p.owner]!;
    if (!owner.alive) continue;
    // An owner whose form a charm took (charmAi.ts removeForms, unit.ai.formsTaken; U l.14487–14488) provides no area aura its sheet lost
    // with the form (Tree of Life's 34123 goes with 33891) until the form is back.
    if (owner.ai.formsTaken && owner.sheet && !owner.sheet.auras.includes(p.spell)) continue;
    let mask = 0;
    if (owner === u) mask = recordMask(p.spell);
    else for (const e of p.effects) if (inMap(world, owner, { spell: p.spell, raid: p.reach === "raid", radius: e.radius }, u)) mask |= 1 << e.i;
    if (mask) out.push({ provision: p, mask, at: world.time });
  }
  return out;
}

/**
 * The last resolution per unit, a cache that changes no result: the same offers (by provider, spell and mask) against the set they gave
 * resolve to that set again (a held buff keeps its `since`, a refused area application arrives last again), so they are not resolved anew.
 */
const resolved = new WeakMap<Unit, { offers: string; received: readonly Received[]; list: Received[] }>();

/** Each player's received set from its offers now (resolveReceived) with Damage Reduction's companions, into its sheet (setReceived). */
function remap(world: World, at: number): void {
  for (const u of inWorld(world)) {
    if (u.kind !== "player" || !u.sheet) continue;
    const offers = offersTo(world, u);
    const key = offers.map((o) => `${o.provision.owner}/${o.provision.spell}/${o.mask}`).join(";");
    const last = resolved.get(u);
    // The same offers against the set they gave: setReceived would find that set again (`same`) and change nothing.
    if (last && last.offers === key && last.received === u.received) continue;
    const list = damageReductionOf(world, u, resolveReceived(u, offers, u.received ?? []));
    setReceived(world, u, list, at);
    resolved.set(u, { offers: key, received: u.received!, list });
  }
}

/** Blessing of Sanctuary's and Greater Blessing of Sanctuary's first ranks; the caster's 67480 and the target's Damage Reduction 68066. */
const SANCTUARY: ReadonlySet<number> = new Set([BLESSING_SPELLS[BLESSING.SANCTUARY].greater, BLESSING_SPELLS[BLESSING.SANCTUARY].small]);
const SANCTUARY_BUFF = 67480, DAMAGE_REDUCTION = 68066;

/**
 * What a received Blessing of Sanctuary or Renewed Hope brings with it, after it in the set [Fable, 5 Dec 2026]:
 * - 67480 (strength and stamina +10 %) from a Sanctuary's caster: spell_pal_blessing_of_sanctuary's AfterEffectApply casts it on the
 *   target and its AfterEffectRemove removes the caster's (PAL l.573–584), so it lasts as the blessing does; the caster's amounts;
 * - Damage Reduction 68066 (damage taken −3 %) from the receiver itself, one at a time: spell_gen_damage_reduction_aura (on both, GEN
 *   l.2706–2745; Renewed Hope 63944 since S5b Task 28) has the target cast it in OnEffectApply (l.2724–2728); OnEffectRemove (l.2730–2740)
 *   removes it when no Sanctuary, Renewed Hope or Vigilance is left.
 */
function damageReductionOf(world: World, unit: Unit, list: Received[]): Received[] {
  const out: Received[] = [];
  for (const r of list) {
    out.push(r);
    if (r.from === null) continue;
    const sanctuary = SANCTUARY.has(firstRankOf(r.spell));
    if (!sanctuary && r.spell !== RENEWED_HOPE_BUFF) continue;
    if (sanctuary) out.push({ spell: SANCTUARY_BUFF, from: r.from, amounts: castAmounts(world.units[r.from]!.sheet!, SANCTUARY_BUFF), ...(r.since !== undefined ? { since: r.since } : {}) });
    if (!out.some((x) => x.spell === DAMAGE_REDUCTION)) out.push({ spell: DAMAGE_REDUCTION, from: unit.id, ...(r.since !== undefined ? { since: r.since } : {}) });
  }
  return out;
}

/**
 * A priest's Renewed Hope cast (57472's trigger 63944): the living raid members within its radius (TARGET_UNIT_CASTER_AREA_RAID, 3D) get
 * it for its 60 s, replacing his older one; a member out of range keeps the older until it runs out (S5b Task 28).
 */
export function renewedHopeFrom(world: World, priest: Unit): void {
  const b = world.run!.buffs!, rec = recordOf(RENEWED_HOPE_BUFF)!;
  for (const u of inWorld(world)) {
    if (u.kind !== "player" || !u.alive || dist3(u.pos, u.z, priest.pos, priest.z) > rec.effects[0]!.radius) continue;
    b.cast[u.id] = [...(b.cast[u.id] ?? []).filter((r) => !(r.spell === RENEWED_HOPE_BUFF && r.from === priest.id)),
      { spell: RENEWED_HOPE_BUFF, from: priest.id, at: world.time, until: world.time + rec.cast!.duration }];
  }
  b.dirty = true;
}

/**
 * Inspiration 15359 from `healer` on `target` (15363's trigger): the target's cast list holds it from the healer for its 15 s, replacing
 * the healer's older one (a cast buff with `until`). A model healer's roll (modelProcs.ts modelHeal) and a runner's real proc (the
 * provision hook below) both write it here.
 */
export function inspirationOn(world: World, healer: Unit, target: Unit): void {
  const b = world.run!.buffs!, rec = recordOf(INSPIRATION)!;
  b.cast[target.id] = [...(b.cast[target.id] ?? []).filter((r) => !(r.spell === INSPIRATION && r.from === healer.id)),
    { spell: INSPIRATION, from: healer.id, at: world.time, until: world.time + rec.cast!.duration }];
  b.dirty = true;
}

/**
 * A runner priest's procs into the cast list (S7a2 Task 13) [Fable, 6 Dec 2026, Q6]: 57472's trigger 63944 renews her Renewed Hope as
 * priestRates does a model's (renewedHopeFrom), 15363's trigger 15359 writes Inspiration on the proc's target. Ours: a world without
 * S5's raid buffs (`world.run?.buffs` absent, a lab) has no cast list, so the hook writes nothing there, and the trigger is not cast
 * either (no aura stands in for the provision anywhere). Registered here, beside the cast list; runner.ts imports this module so that
 * the hooks exist wherever a runner priest procs.
 */
provisionHooks.set(RENEWED_HOPE_BUFF, (w, priest) => { if (w.run?.buffs) renewedHopeFrom(w, priest); });

/** Horn of Winter 57623 (the Frost DK's kit since 17 Dec 2026). */
export const HORN_OF_WINTER = 57623;
/**
 * A provision cast's buff (hooks.ts castProvisions; Fable's decision on S12a1 Task 10, 6 Dec 2026, route (B)): Horn of Winter's effects at
 * TARGET_UNIT_CASTER_AREA_RAID 56 (effect 0's TargetA, effect 1's TargetB after SIC l.846–851), both 30 yd: SelectImplicitAreaTargets
 * (S l.1341–1424), the reference the caster (SI l.269), with TARGET_CHECK_RAID (S l.9433–9442: a valid assist target in the caster's raid,
 * friendly.ts) and the caster reference's distance (S l.9521–9524: IsWithinDist3d O l.1359–1362, the exact 3D distance below the radius + the
 * member's object size, his combat reach, O l.2904–2907): the living raid players so near, the caster among them. Each one's cast list holds it
 * from the caster for its duration (SpellDuration 2 min with the caster's SPELLMOD_DURATION: the Glyph of Horn of Winter 58680's +1 min when
 * held; auras.ts auraDurations), replacing his older one; a member out of range keeps the older until it runs out. At the caster's death
 * the buffs run out at their own time (unitDied: a finite cast buff keeps its `until`), so they lapse unless another cast renews them.
 * [I] The raid's pets are not given it (the cast lists are the players'; the server's TARGET_CHECK_RAID takes a member's pet too).
 */
export function castProvisionFrom(world: World, caster: Unit, spell: number, at: number, prePull = false): void {
  if (spell !== HORN_OF_WINTER) throw new Error(`${caster.name}: the provision cast of ${spell} is not built`);
  const b = world.run!.buffs!, info = spellInfo(spell);
  const radius = info.effects[0]!.radius;
  if (info.effects.some((e) => e.radius !== radius)) throw new Error(`spell ${spell}: effects of different radii are not built`);
  const until = at + auraDurations(caster, info).max;
  for (const u of inWorld(world)) {
    if (u.kind !== "player" || !u.alive || !isValidAssistTarget(world, caster, u) || !isInRaidWith(caster, u)) continue;
    // The cast before the pull reaches the whole raid: the raid buffs gathered, before anyone takes the start's place (initRaidBuffs'
    // rule for every pre-pull buff, raid or party reach given by group without distance).
    if (!prePull && !(dist3(u.pos, u.z, caster.pos, caster.z) < radius + u.combatReach)) continue;
    b.cast[u.id] = [...(b.cast[u.id] ?? []).filter((r) => !(r.spell === spell && r.from === caster.id)), { spell, from: caster.id, at, until }];
  }
  b.dirty = true;
}
// A runner Frost DK's Horn of Winter cast (cast.ts launch). A world without S5's raid buffs (a lab) has no cast list: the cast gives nothing.
provisionHooks.set(HORN_OF_WINTER, (w, dk, _target, at) => { if (w.run?.buffs) castProvisionFrom(w, dk, HORN_OF_WINTER, at); });
if (!castProvisions.has(HORN_OF_WINTER)) throw new Error(`Horn of Winter ${HORN_OF_WINTER} is not in hooks.ts castProvisions`);
provisionHooks.set(INSPIRATION, (w, healer, target) => { if (w.run?.buffs && target) inspirationOn(w, healer, target); });

/**
 * The blessings at the build: mod-playerbots' planner (blessingPlan.ts planBlessings) over the raid's units, with the playbook's overrides
 * (`buffs.blessings`, S5b); each into the member's cast list in its order.
 */
export function assignBlessings(world: World, provisions: readonly RaidProvision[], cast: Record<number, CastHeld[]>): void {
  const players = inWorld(world).filter((u) => u.kind === "player" && u.cls && u.role);
  const paladins = [...new Set(provisions.filter((p) => p.kind === "blessing").map((p) => p.owner))].sort((a, b) => a - b)
    .map((id) => ({ id, name: world.units[id]!.name, spells: provisions.filter((p) => p.owner === id && p.kind === "blessing").map((p) => p.spell) }));
  const renewedHope = players.some((u) => u.cls === "priest" && u.sheet!.auras.some((a) => RENEWED_HOPE.includes(a)));
  const members = players.map((u) => ({ id: u.id, name: u.name, cls: u.cls!, role: u.role! as string }));
  for (const a of planBlessings(members, paladins, renewedHope, world.playbook?.buffs?.blessings)) (cast[a.member] ??= []).push({ spell: a.spell, from: a.paladin, at: world.time });
}

/**
 * The build's buffs (buildScenario, after everyone stands where the start has them): the provisions, each unit's cast buffs (raid reach:
 * the raid; party reach: its subgroup, IsInPartyWith), the blessings (assignBlessings, Task 15; blessingPlan.ts, S5b Task 21), the first map, the boss's debuffs
 * (mapDebuffs, S5a4); health and mana full (the raid buffed before the pull). What a member would bring that S5a does not build is a `notBuilt` event each; the run goes on [Fable,
 * 2 Dec 2026].
 */
export function initRaidBuffs(world: World): void {
  const run = world.run!;
  const players = inWorld(world).filter((u) => u.kind === "player");
  // Each sheet its own (no received set): own passives are what it holds without received buffs (resolveReceived reads them).
  for (const u of players) setReceived(world, u, [], world.time);
  const provisions = raidProvisions(world);
  const cast: Record<number, CastHeld[]> = {};
  for (const u of players) cast[u.id] = provisions.filter((p) => p.kind === "cast" && !p.single && !p.byCast && !LATER.has(p.spell) && (p.reach === "raid" || world.units[p.owner]!.group === u.group))
    .map((p) => ({ spell: p.spell, from: p.owner, at: world.time }));
  assignBlessings(world, provisions, cast);
  // Focus Magic on its target (S5b Task 27): the playbook's, else mod-playerbots' choice (raidChoices.ts focusMagicTargetOf) in the raid's order.
  const raid = players.map((u) => ({ name: u.name, cls: u.cls!, role: u.role! }));
  for (const p of provisions.filter((x) => x.spell === FOCUS_MAGIC)) {
    const mage = world.units[p.owner]!;
    const name = world.playbook?.buffs?.focusMagic?.[mage.name] ?? focusMagicTargetOf(raid, mage.name);
    const target = players.find((u) => u.name === name);
    if (target) (cast[target.id] ??= []).push({ spell: FOCUS_MAGIC, from: mage.id, at: world.time });
  }
  run.buffs = { provisions, cast, mapAt: world.time + UPDATE_TARGET_MAP_INTERVAL };
  // Renewed Hope from each priest that gives it (S5b Task 28): the raid is shielded before the pull (spec "They are up from the pull").
  for (const p of provisions.filter((x) => x.spell === RENEWED_HOPE_BUFF)) renewedHopeFrom(world, world.units[p.owner]!);
  // A provision cast's buff is up at the pull as his cast before it (spec S12 Q5: "the pull: his sheet holds it, his rotation renews it"),
  // its duration from the build, as Renewed Hope's shield above.
  for (const p of provisions.filter((x) => x.byCast)) castProvisionFrom(world, world.units[p.owner]!, p.spell, world.time, true);
  for (const m of missingProvisions(world)) emit(world, { e: "notBuilt", unit: m.owner, spell: m.spell, why: m.why });
  remap(world, world.time);
  // The debuffs lie from the pull on (spec "They are up from the pull"): at the build the boss holds them already.
  mapDebuffs(world, world.time);
  // Full health, mana and energy; runic power and rage start at 0 (Player::InitRunes, InitStatsForLevel; Unit::setPowerType's rage, U l.6838–6841:
  // a bear druid's too). By the power type, not the class (the Feral Druid, 11 Dec 2026).
  for (const u of players) {
    u.hp = u.maxHp;
    const type = casterState(u)?.powerType;
    const zero = u.cls === "deathknight" || u.cls === "warrior" || type === POWER.RUNIC_POWER || type === POWER.RAGE;
    if (u.maxPower !== undefined && !zero) u.power = u.maxPower;
  }
}

/**
 * The system: a cast buff that ran out (its dead provider's duration, providerGone) leaves the lists and the sets at once; a map every
 * 500 ms (UPDATE_TARGET_MAP_INTERVAL SA l.45; out of range at the next map, SA l.832–835), the debuffs' with it (mapDebuffs).
 */
export const raidBuffs: System = (world) => {
  const b = world.run?.buffs;
  if (!b) return;
  // The model rates of S5b's extras (modelProcs.ts [I]) first: they change held auras and cast lists (`dirty`).
  focusMagicRate(world); priestRates(world);
  let changed = false;
  for (const [id, list] of Object.entries(b.cast)) {
    const kept = list.filter((r) => r.until === undefined || r.until > world.time);
    if (kept.length !== list.length) { b.cast[Number(id)] = kept; changed = true; }
  }
  // The playbook's heroism rules (heroism.ts, S5b); a cast list changed elsewhere (`dirty`: modelProcs.ts's rates) remaps too.
  if (heroismRules(world)) changed = true;
  if (b.dirty) { changed = true; b.dirty = false; }
  if (!changed && world.time < b.mapAt) return;
  const map = world.time >= b.mapAt;
  if (map) b.mapAt = world.time + UPDATE_TARGET_MAP_INTERVAL;
  remap(world, world.time);
  if (map) mapDebuffs(world, world.time);
};

/**
 * A unit's death (the kill hook, RemoveAllAurasOnDeath U l.5423–5444):
 * - as a receiver, its cast buffs and its area applications go at once (not death-persistent, U l.5427–5434);
 * - as a provider, its area auras' applications go at once (the owner's aura and its applications); its finite cast buffs on each
 *   receiver run out with their own duration from now [Fable, 2 Dec 2026: Horn of Winter's 120 s would otherwise outlive it]; an
 *   infinite one stays.
 * areaAura.ts's held areas go as before.
 */
function unitDied(world: World, unit: Unit, at: number): void {
  const b = world.run?.buffs;
  if (!b) return;
  if (unit.kind === "player" && unit.sheet) { b.cast[unit.id] = []; setReceived(world, unit, [], at); }
  for (const list of Object.values(b.cast)) for (const r of list) {
    // Renewed Hope's 60 s run from its priest's death [Fable, 5 Dec 2026] (no more shields: the renewal's `until` is replaced).
    if (r.from !== unit.id || (r.until !== undefined && r.spell !== RENEWED_HOPE_BUFF)) continue;
    const p = b.provisions.find((x) => x.owner === r.from && x.spell === r.spell)!;
    if (p.duration !== -1) r.until = at + p.duration;
  }
  if (b.provisions.some((p) => p.owner === unit.id && p.kind === "area")) remap(world, at);
  providerDied(world, unit, at);
}
const leaveHeld = castHooks.leaveOwnedAreas;
castHooks.leaveOwnedAreas = (world, unit, at) => { leaveHeld?.(world, unit, at); unitDied(world, unit, at); };

// ---- The boss debuffs (S5a4 Task 18) ----

/** The debuffs' targets: the boss and the attackable living units of the raid's kill order (the playbook's, else the module's, bots.ts). */
function debuffTargets(world: World): Unit[] {
  const kinds = new Set((world.playbook?.targets ?? bossOf(world.boss!).targets).map((t) => t.unit));
  return inWorld(world).filter((u) => u.alive && u.kind !== "player" && (u.kind === "boss" || kinds.has(u.kind)) && isAttackable(world, u));
}

/** SPELL_ATTR1_FINISHING_MOVE_DAMAGE and _DURATION (SD l.427, 429): SpellInfo::NeedsComboPoints (SI l.1311–1314). */
const FINISHING_MOVE = { ex: 1, bit: 0x00100000 | 0x00400000 };
/**
 * [I] An infinite debuff a script keeps up while its provider's own auras are on the target: Savage Combat 58683 goes within 1 s of the
 * rogue's last poison on the target (spell_rog_savage_combat, spell_rogue.cpp l.69–93). A model rogue's poisons are not modelled (a runner
 * rogue's are since 17 Dec 2026, and her debuff comes and goes by the script, scripts/rogue.ts): at her death it lasts Deadly Poison IX
 * 57970's 12 s (Spell.dbc, read 5 Dec 2026 with tools/spell-dump.ts), as her last poison would.
 */
const KEPT_BY_PROVIDER: Readonly<Record<number, number>> = { 58683: 12000 };

/** A held aura's first aura effect's amount (the stack rule's comparison, as resolveReceived's amountOf). */
function firstAmount(spell: number, amounts: Record<number, number> | undefined, aura?: Aura): number {
  const e = recordOf(spell)!.effects.find((x) => AURA_EFFECTS.has(x.effect) && x.aura)!;
  return aura ? heldAmount(aura, e) : amounts?.[e.i] ?? e.points;
}

/**
 * One debuff provision on one target, through the runner's applyAura with the provider as caster (its spell mods: Improved Faerie Fire,
 * Improved Icy Touch, the paladin's talents) [Fable, 2 Dec 2026, decision 5]:
 * - held from a living provider: kept up (`until` Infinity; the build-up at the pull, such as Sunder Armor's stacks, is not modelled, spec
 *   [I]); held from a dead one: its own duration runs (providerDied), and when it has run out the next map applies it from the next;
 * - absent: from the first living provider in holder order (byHolderOrder: the strongest application, then the raid's order, a runner's
 *   fixed share last) [Fable, 2 Dec 2026, decision 7], after the target's immunities (SpellHitResult O l.3750–3772: an immune target takes
 *   nothing; some immune effects only is not built, as in cast.ts) and the stack rules against what it holds (Aura::CanStackWith SA
 *   l.2061–2213, SpellSpecific per caster included: a curse, a sting, a judgement): rule 4 the larger (IsHighestExclusiveAura U
 *   l.4357–4365); any other refusal, the newer replaces the older (_RemoveNoStackAurasDueToAura U l.4742–4751); rule 3 both.
 * A runner's held debuff is never extended (S6c1). A runner's aura it would replace is not built (an error): the runner's own applications do not run the stack rules, so the pair would
 * not stay as the server has it. A spell that stacks (StackAmount ≥ 2) is put on at its full stacks [I].
 */
function keepDebuff(world: World, target: Unit, providers: readonly RaidProvision[], at: number): void {
  const spell = providers[0]!.spell;
  const held = target.auras.find((a) => a.spell === spell);
  // A runner's held debuff (S6c1: Durgur's judgement, 54499, 26017, 68055 from his own hits) keeps its own end: the runner refreshes it
  // with its casts, so keeping it up here would count it twice and make it last forever [Fable, 5 Dec 2026].
  if (held) { const source = world.units[held.source]!; if (source.alive && !casterState(source)) held.until = Infinity; return; }
  const first = byHolderOrder(providers.filter((p) => world.units[p.owner]!.alive).map((provision) => ({ provision })))[0];
  if (!first) return;
  const owner = world.units[first.provision.owner]!;
  const info = spellInfo(spell);
  if (isImmuneToSpell(world, target, info)) return;
  const auraEffects = info.effects.filter((e) => AURA_EFFECTS.has(e.effect));
  if (auraEffects.some((e) => isImmuneToEffect(world, target, info, e))) throw new Error(`${target.name}: debuff ${spell} with some of its effects immune (an aura with some of its effects only) is not built`);
  const next = { spell, caster: owner.id, area: false };
  for (const a of [...target.auras]) {
    if (a.since === undefined || !recordOf(a.spell)) continue;
    if (canStackWith(next, { spell: a.spell, caster: a.source, area: false })) continue;
    if (checkSpellGroupStackRules(spell, a.spell) === STACK_RULE.EXCLUSIVE_HIGHEST) {
      const r = highestExclusive({ spell, amount: firstAmount(spell, first.provision.amounts), mask: recordMask(spell), maxDuration: info.cast.maxDuration },
        { spell: a.spell, amount: firstAmount(a.spell, undefined, a), mask: recordMask(a.spell), maxDuration: a.max === Infinity ? -1 : a.max ?? -1 });
      if (r === "refuse") return;
      if (r === "keep") continue;
    }
    if (casterState(world.units[a.source]!)) throw new Error(`${target.name}: debuff ${spell} from ${owner.name} would replace runner aura ${a.spell} of unit ${a.source}: not built`);
    removeAuraEntry(world, target, a, "default", at);
  }
  const rng = unitRng(world, owner);
  let aura = applyAura(world, owner, target, info, at, rng);
  while ((aura.stacks ?? 1) < info.cast.stackAmount) aura = applyAura(world, owner, target, info, at, rng);
  aura.until = Infinity;
  // CalcSpellDuration (O l.3383–3399): a finisher's duration grows with the combo points, the provider's at five [I].
  if (hasAttr(info, FINISHING_MOVE)) aura.max = info.cast.maxDuration;
}

/** The debuffs at a map: each spell's providers (raid order), on each target. */
function mapDebuffs(world: World, at: number): void {
  const b = world.run!.buffs!;
  const bySpell = new Map<number, RaidProvision[]>();
  for (const p of b.provisions) if (p.kind === "debuff") { const l = bySpell.get(p.spell) ?? []; l.push(p); bySpell.set(p.spell, l); }
  if (!bySpell.size) return;
  for (const target of debuffTargets(world)) for (const providers of bySpell.values()) keepDebuff(world, target, providers, at);
}

/**
 * A provider's death: its debuffs on the targets run their own duration from now (spec: "a debuff by its own duration"; an aura outlives
 * its caster, RemoveAllAurasOnDeath U l.5423–5444 removes the dead unit's own); an infinite one kept by a script, KEPT_BY_PROVIDER's
 * time; any other infinite one is not built (an error).
 */
function providerDied(world: World, unit: Unit, at: number): void {
  for (const t of inWorld(world)) for (const a of t.auras) {
    if (a.source !== unit.id || a.until !== Infinity || !isProviderDebuff(a.spell) || t.kind === "player") continue;
    const own = a.max === undefined || a.max === Infinity ? KEPT_BY_PROVIDER[a.spell] : a.max;
    if (own === undefined) throw new Error(`${t.name}: debuff ${a.spell} of infinite duration from dead ${unit.name}: its end is not built`);
    a.until = at + own;
  }
}
