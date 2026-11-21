// A player's ability use: the global cooldown, cooldowns, runes and runic power, range, damage and
// threat. The Blood Death Knight's kit first (the owner's first characters, decision 5); figures from
// Spell.dbc (tools/spell-dump.ts), weapon and attack power figures [I] until the preset characters carry
// their gear. Threat follows AzerothCore's rule shape (damage × the presence's and the ability's
// modifiers), the modifiers [I].

import type { Unit, World } from "./types.ts";
import { addAura, addThreat, dealDamage, hasAura, heal, meleeRange } from "./combat.ts";
import { dist, dist3 } from "./geometry.ts";
import { emit, inWorld, type System } from "./world.ts";
import { isAttackable } from "./units.ts";

type Rune = "blood" | "frost" | "unholy";
type Refusal = "ok" | "gcd" | "cooldown" | "runes" | "power" | "range" | "target" | "dead";

interface Ability {
  spell: number;
  /** Runes it spends (one of each listed kind). */
  runes: Rune[];
  /** Runic power it costs (negative: it gives). */
  rp: number;
  cooldown: number;
  gcd: boolean;
  /** Range beyond the two hitboxes; 0 for melee range; null for a spell on oneself. */
  range: number | null;
  hit(world: World, caster: Unit, target: Unit | null): void;
}

/** [I] A two-handed weapon's swing at level 80 with raid gear, and its speed. */
const WEAPON = { damage: 3000, speed: 3600, normalized: 3.3 };
/** [I] Frost Presence's threat (the tank presence in 3.3.5a) and the damage taken it saves. */
const PRESENCE_THREAT = 2.07;

export interface DkState { gcdUntil: number; cooldowns: Record<string, number>; runes: number[]; rp: number; swingAt: number; auto: boolean }

const RUNE_KIND: Rune[] = ["blood", "blood", "frost", "frost", "unholy", "unholy"];

function state(unit: Unit): DkState {
  const ai = unit.ai as { dk?: DkState };
  return (ai.dk ??= { gcdUntil: 0, cooldowns: {}, runes: [0, 0, 0, 0, 0, 0], rp: 0, swingAt: 0, auto: true });
}

/** A strike's damage: a share of the weapon's swing plus the spell's own bonus. */
const weapon = (percent: number, bonus: number) => (WEAPON.damage * percent) / 100 + bonus;

function strike(world: World, caster: Unit, target: Unit, spell: number, amount: number, threatMod = 1): void {
  dealDamage(world, caster, target, spell, amount);
  if (isAttackable(world, target)) addThreat(target, caster, amount * PRESENCE_THREAT * threatMod);
}

export const DK_KIT: Record<string, Ability> = {
  // Plague Strike 49921: 50 % weapon + 378, Blood Plague (55078).
  plagueStrike: { spell: 49921, runes: ["unholy"], rp: -10, cooldown: 0, gcd: true, range: 0, hit: (w, c, t) => { strike(w, c, t!, 49921, weapon(50, 378)); addAura(w, t!, 55078, 15000, c); } },
  // Icy Touch 49909: 245 frost damage (plus attack power [I]), Frost Fever (55095), 20 yd.
  icyTouch: { spell: 49909, runes: ["frost"], rp: -10, cooldown: 0, gcd: true, range: 20, hit: (w, c, t) => { strike(w, c, t!, 49909, 245 + 900, 7); addAura(w, t!, 55095, 15000, c); } },
  // Heart Strike 55262: 50 % weapon + 736, more per disease on the target [I: +10 % each].
  heartStrike: { spell: 55262, runes: ["blood"], rp: -10, cooldown: 0, gcd: true, range: 0, hit: (w, c, t) => {
    const diseases = (hasAura(t!, 55078) ? 1 : 0) + (hasAura(t!, 55095) ? 1 : 0);
    strike(w, c, t!, 55262, weapon(50, 736) * (1 + 0.1 * diseases));
  } },
  // Death Strike 49924: 75 % weapon + 297; heals 5 % of maximum health per disease on the target.
  deathStrike: { spell: 49924, runes: ["frost", "unholy"], rp: -15, cooldown: 0, gcd: true, range: 0, hit: (w, c, t) => {
    strike(w, c, t!, 49924, weapon(75, 297));
    const diseases = (hasAura(t!, 55078) ? 1 : 0) + (hasAura(t!, 55095) ? 1 : 0);
    heal(w, c, c, 49924, c.maxHp * 0.05 * diseases);
  } },
  // Rune Strike 56815: 150 % weapon, 20 runic power, high threat [I: × 1.75].
  runeStrike: { spell: 56815, runes: [], rp: 20, cooldown: 0, gcd: false, range: 0, hit: (w, c, t) => strike(w, c, t!, 56815, weapon(150, 0), 1.75) },
  // Death and Decay 49938: 10 s on the ground, 10 yd, ticks every second [I: 62 + attack power share].
  deathAndDecay: { spell: 49938, runes: ["blood", "frost", "unholy"], rp: -15, cooldown: 30000, gcd: true, range: 30, hit: (w, c, t) => {
    (c.ai as { dnd?: { x: number; y: number; until: number; next: number } }).dnd = { x: t!.pos.x, y: t!.pos.y, until: w.time + 10000, next: w.time + 1000 };
  } },
  // Dark Command 56222: taunt, 30 yd, 8 s cooldown.
  darkCommand: { spell: 56222, runes: [], rp: 0, cooldown: 8000, gcd: false, range: 30, hit: (w, c, t) => {
    const top = Math.max(0, ...t!.threat.filter((v) => v !== undefined));
    t!.threat[c.id] = top + 1;
    t!.target = c.id;
    emit(w, { e: "target", unit: t!.id, target: c.id });
    addAura(w, t!, 56222, 3000, c);
  } },
  // Icebound Fortitude 48792: −30 % damage taken for 12 s, 20 runic power, 2 min.
  iceboundFortitude: { spell: 48792, runes: [], rp: 20, cooldown: 120000, gcd: false, range: null, hit: (w, c) => addAura(w, c, 48792, 12000, c) },
  // Vampiric Blood 55233: +15 % maximum health and +35 % healing taken for 10 s, 1 min.
  vampiricBlood: { spell: 55233, runes: ["blood"], rp: -10, cooldown: 60000, gcd: false, range: null, hit: (w, c) => {
    addAura(w, c, 55233, 10000, c);
    const extra = Math.round(c.maxHp * 0.15);
    c.maxHp += extra; c.hp += extra;
    (c.ai as { vbExtra?: number; vbUntil?: number }).vbExtra = extra;
    (c.ai as { vbUntil?: number }).vbUntil = w.time + 10000;
  } },
};

/** Uses an ability: "ok", or why not. */
export function useAbility(world: World, caster: Unit, id: string): Refusal {
  const ability = DK_KIT[id];
  if (!ability) return "target";
  if (!caster.alive) return "dead";
  const s = state(caster);
  if (ability.gcd && world.time < s.gcdUntil) return "gcd";
  if ((s.cooldowns[id] ?? 0) > world.time) return "cooldown";
  const target = ability.range === null ? null : caster.target === null ? null : world.units[caster.target] ?? null;
  if (ability.range !== null) {
    if (!target?.alive) return "target";
    const reach = ability.range === 0 ? meleeRange(caster, target) : ability.range + caster.combatReach + target.combatReach;
    if (dist3(caster.pos, caster.z, target.pos, target.z) > reach) return "range";
  }
  // Runes: one ready rune of each kind needed (ready = its time has come).
  const picks: number[] = [];
  for (const kind of ability.runes) {
    const index = RUNE_KIND.findIndex((k, i) => k === kind && s.runes[i]! <= world.time && !picks.includes(i));
    if (index < 0) return "runes";
    picks.push(index);
  }
  if (ability.rp > 0 && s.rp < ability.rp) return "power";
  for (const i of picks) s.runes[i] = world.time + 10000;
  s.rp = Math.max(0, Math.min(100, s.rp - ability.rp));
  if (ability.gcd) s.gcdUntil = world.time + 1500;
  if (ability.cooldown) s.cooldowns[id] = world.time + ability.cooldown;
  emit(world, { e: "spell", unit: caster.id, spell: ability.spell, target: target?.id ?? null });
  ability.hit(world, caster, target);
  return "ok";
}

/** Auto attack, Death and Decay's ticks, Vampiric Blood's end; damage taken reductions are read by combat. */
export const abilities: System = (world) => {
  for (const unit of inWorld(world)) {
    const s = (unit.ai as { dk?: DkState }).dk;
    if (!s || !unit.alive) continue;
    const target = unit.target === null ? undefined : world.units[unit.target];
    if (s.auto && target?.alive && isAttackable(world, target) && world.combatStart !== null && world.time >= s.swingAt && dist3(unit.pos, unit.z, target.pos, target.z) <= meleeRange(unit, target)) {
      s.swingAt = world.time + WEAPON.speed;
      strike(world, unit, target, 6603, WEAPON.damage);
      s.rp = Math.min(100, s.rp + 10);
    }
    const ai = unit.ai as { dnd?: { x: number; y: number; until: number; next: number }; vbExtra?: number; vbUntil?: number };
    if (ai.dnd && world.time >= ai.dnd.next && ai.dnd.next <= ai.dnd.until) {
      ai.dnd.next += 1000;
      for (const enemy of inWorld(world))
        if (enemy.alive && isAttackable(world, enemy) && dist(enemy.pos, ai.dnd) <= 10 + enemy.combatReach) strike(world, unit, enemy, 49938, 62 + 450, 1.9);
    }
    if (ai.vbUntil !== undefined && world.time >= ai.vbUntil) {
      unit.maxHp -= ai.vbExtra ?? 0;
      unit.hp = Math.min(unit.hp, unit.maxHp);
      delete ai.vbUntil; delete ai.vbExtra;
    }
  }
};

export const DK = { state, kit: DK_KIT, runeKinds: RUNE_KIND };
