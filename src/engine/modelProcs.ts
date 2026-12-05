// The [I] rates by which model units take part in procs they cannot raise (stage S5b): a model unit has no casts, swings or crits of
// its own (models.ts: output per second), so a proc that a real hit, heal or crit would roll is rolled per step at the rate such a unit
// would see. Each is named where it is used; the guide or code each rate stands for is cited beside it. Fable's decision 5 (25 Nov 2026)
// stands: a model keeps no power, so a mana proc gives it nothing.

import type { Unit, World } from "./types.ts";
import { heal } from "./combat.ts";
import { next, unitRng } from "./rng.ts";
import { recordOf, spellInfo } from "./spells/data.ts";
import { pctOf } from "./spells/scripts/common.ts";
import { inWorld } from "./world.ts";
import { casterState } from "./spells/state.ts";
import { applyAura } from "./spells/auras.ts";
import { FOCUS_MAGIC, FOCUS_MAGIC_PROC, INSPIRATION, INSPIRATION_TALENT, RENEWED_HOPE_BUFF, RENEWED_HOPE_TALENT } from "./character/providers.ts";
import { renewedHopeFrom } from "./raidBuffs.ts";

/** Judgement of Light 20185 and its heal 20267 (PAL enum). */
const JUDGEMENT_OF_LIGHT = 20185, JOL_HEAL = 20267;
/** Judgement of Light 20185's procs per minute (spell_proc, update 2026_02_18_01 l.106): 15. */
const JOL_PPM = 15;
/**
 * [I] A model's hit step at `target` (bots.ts) [Fable, 5 Dec 2026, question 1]: Judgement of Light on the target heals the attacker as a
 * continuous attacker's procs would, one roll a step at min(1, 15 × seconds / 60), CountPctFromMaxHealth of the aura's amount (PAL
 * l.1347–1357), the paladin as the healer (the cast's original caster, l.1356). Wisdom gives a model nothing (decision 5). It draws only
 * when the target holds 20185.
 */
export function modelHit(world: World, attacker: Unit, target: Unit, seconds: number): void {
  const jol = target.auras.find((a) => a.spell === JUDGEMENT_OF_LIGHT);
  if (!jol || !attacker.alive) return;
  if (next(unitRng(world, attacker)) >= Math.min(1, (JOL_PPM * seconds) / 60)) return;
  const pct = recordOf(JUDGEMENT_OF_LIGHT)!.effects[0]!.points;
  heal(world, world.units[jol.source] ?? attacker, attacker, JOL_HEAL, pctOf(attacker.maxHp, pct));
}

/** [I] A model caster's cast interval (ms): a 2.5 s cast, the guides' Shadow Bolt / Greater Heal; used where a model's casts are rolled. */
export const MODEL_CAST_MS = 2500;
/**
 * [I] Focus Magic on a model target [Fable, 5 Dec 2026, question 2]: each step the target, alive and in the fight, crits a cast with
 * min(1, step / MODEL_CAST_MS) × its sheet's spell crit / 100; a crit gives the mage 54648 (MAG l.608–616) through applyAura, while the
 * mage lives (CheckProc l.597–606). The mage's held aura is the runner's (rolls.ts spellCritChance's held sum), not a received buff. A
 * runner target procs it for real (scripts/mage.ts).
 */
export function focusMagicRate(world: World): void {
  if (world.combatStart === null) return;
  for (const u of inWorld(world)) {
    if (u.kind !== "player" || !u.alive || casterState(u)) continue;
    const fm = u.received?.find((r) => r.spell === FOCUS_MAGIC && r.from !== null);
    const mage = fm ? world.units[fm.from!] : undefined;
    if (!mage?.alive) continue;
    const rng = unitRng(world, u);
    if (next(rng) >= Math.min(1, world.step / MODEL_CAST_MS) * (u.sheet!.spellCrit / 100)) continue;
    applyAura(world, u, mage, spellInfo(FOCUS_MAGIC_PROC), world.time, rng);
  }
}

/** Renewed Hope's proc cooldown (spell_proc of 57472: 15 s). */
const RENEWED_HOPE_COOLDOWN = 15000;
/**
 * [I] Renewed Hope from a model priest [Fable, 5 Dec 2026, question 4 changed: no roll]: a discipline priest shields at least as often as
 * the talent's 15 s cooldown, so while he lives each living priest holding 57472 renews it every 15 s (renewedHopeFrom; the first at the
 * build, raidBuffs.ts initRaidBuffs); after his death it runs its 60 s (raidBuffs.ts unitDied). It draws nothing.
 */
export function priestRates(world: World): void {
  const run = world.run!;
  for (const u of inWorld(world)) {
    if (u.kind !== "player" || u.cls !== "priest" || !u.alive || casterState(u) || !u.sheet!.auras.includes(RENEWED_HOPE_TALENT)) continue;
    if (!run.buffs!.provisions.some((p) => p.owner === u.id && p.spell === RENEWED_HOPE_BUFF)) continue;
    const ready = (run.renewedHopeReady ??= {});
    if (ready[u.id] === undefined) { ready[u.id] = world.time + RENEWED_HOPE_COOLDOWN; continue; }
    if (ready[u.id]! > world.time) continue;
    renewedHopeFrom(world, u);
    ready[u.id] = world.time + RENEWED_HOPE_COOLDOWN;
  }
}

/**
 * [I] A model healer's heal step at `target` (bots.ts) [Fable, 5 Dec 2026, question 4]: Inspiration (15363) on the healed target at the
 * cast rate times its spell crit, min(1, seconds × 1000 / MODEL_CAST_MS) × spell crit / 100; a crit gives the target 15359 from the
 * healer for its 15 s, replacing the healer's older one (a cast buff with `until`). Only with S5b's "extras".
 */
export function modelHeal(world: World, healer: Unit, target: Unit, seconds: number): void {
  const b = world.run?.buffs;
  if (!b?.s5b.includes("extras") || !healer.sheet!.auras.includes(INSPIRATION_TALENT)) return;
  if (!b.provisions.some((p) => p.owner === healer.id && p.spell === INSPIRATION)) return;
  if (next(unitRng(world, healer)) >= Math.min(1, (seconds * 1000) / MODEL_CAST_MS) * (healer.sheet!.spellCrit / 100)) return;
  const rec = recordOf(INSPIRATION)!;
  b.cast[target.id] = [...(b.cast[target.id] ?? []).filter((r) => !(r.spell === INSPIRATION && r.from === healer.id)),
    { spell: INSPIRATION, from: healer.id, at: world.time, until: world.time + rec.cast!.duration }];
  b.dirty = true;
}
