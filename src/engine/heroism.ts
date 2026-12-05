// Heroism as a playbook rule (stage S5b, spec "S5b": "Bloodlust/Heroism is a playbook rule, with its timing set by the owner"): an
// engine-wide mechanic kind every boss module carries (bosses/index.ts), fired by the raid buff system (raidBuffs.ts).
// Heroism 32182 (spell_sha_heroism SHA l.881–907; Spell.dbc read 5 Dec 2026: MOD_MELEE_RANGED_HASTE 192 +30, MOD_SCALE 61 +30,
// HASTE_SPELLS 65 +30, each TARGET_UNIT_CASTER_AREA_RAID 56 within 100 yd; 40 s; recovery 300 s): the targets holding Exhaustion 57723 or
// Sated 57724 removed (l.891–895; SpellInfoCorrections l.990–994 sets its ExcludeTargetAuraSpell to Exhaustion as well); each target hit
// casts Exhaustion at itself (l.897–901; 600 s). The raid is Alliance (Looks.ts CLASS_RACES: a shaman is a Draenei), so Heroism, not
// Bloodlust. Spell group 1122 with Bloodlust and Power Infusion, rule 3: the sheet's haste handlers keep the highest (stacking.ts
// handlerApplied). Model units hold it in their sheets; their output models do not read haste [Fable, 5 Dec 2026, question 3].

import type { MechanicDef } from "./boss.ts";
import type { Mechanic, Playbook } from "./playbook.ts";
import type { Unit, World } from "./types.ts";
import { isHeroic } from "./types.ts";
import { inWorld } from "./world.ts";
import { EXHAUSTION, HEROISM, SATED } from "./character/providers.ts";
import { applyAura } from "./spells/auras.ts";
import { spellInfo } from "./spells/data.ts";
import { unitRng } from "./rng.ts";
import { dist3 } from "./geometry.ts";

/** The engine-wide mechanic kinds every boss module carries (bosses/index.ts): Heroism. A module's own kind of the same id wins. */
export const RAID_MECHANICS: Readonly<Record<string, MechanicDef>> = {
  heroism: {
    rule: "heroism", icon: "heroism",
    label: {
      enGB: "{spell:32182}: a living shaman of these slots casts it once per attempt, at the pull or at the rule's stage or boss health, on every raid member within 100 yd without {spell:57723}.",
      deDE: "{spell:32182}: Ein lebender Schamane dieser Gruppen wirkt ihn einmal pro Versuch, beim Pull oder in der Phase oder ab den Lebenspunkten des Bosses der Regel, auf jedes Schlachtzugsmitglied in 100 m ohne {spell:57723}.",
    },
  },
};

/** Throws on a heroism rule that cannot fire as written: a stage the playbook lacks, a health outside 1–99 (buildScenario). */
export function checkHeroismRules(book: Playbook): void {
  for (const rule of book.mechanics ?? []) {
    if (rule.kind !== "heroism") continue;
    if (rule.stage !== undefined && !book.phases.some((p) => p.id === rule.stage)) throw new Error(`the playbook "${book.boss}": heroism rule ${rule.id}: no stage "${rule.stage}"`);
    if (rule.health !== undefined && !(rule.health >= 1 && rule.health <= 99)) throw new Error(`the playbook "${book.boss}": heroism rule ${rule.id}: health must be 1–99`);
  }
}

/** The rule's caster: the first living shaman of its slots (raid order) whose Heroism is ready (its 300 s recovery, Spell.dbc). */
function casterOf(world: World, rule: Mechanic): Unit | undefined {
  const run = world.run!;
  return inWorld(world).find((u) => u.kind === "player" && u.cls === "shaman" && u.alive && rule.slots.includes(run.slotOf[u.id] ?? "")
    && (run.heroismReady?.[u.id] ?? 0) <= world.time);
}

/**
 * The heroism rules at this step: each fires once per attempt when the boss is engaged (world.combatStart) and its conditions hold (its
 * difficulty, its stage, the boss's health at or below its percent). Its targets: the living raid members within 100 yd of the caster
 * (3D, TARGET_UNIT_CASTER_AREA_RAID) without Exhaustion or Sated (UnitAuraCheck, SHA l.893–894). Each gets Heroism in its cast list for
 * 40 s (a received buff: the sheet's haste, raidBuffs.ts) and Exhaustion as its own held aura (SHA l.900: the target casts it at itself).
 * Returns whether a cast list changed (the system remaps).
 */
export function heroismRules(world: World): boolean {
  const run = world.run!, b = run.buffs!;
  if (world.combatStart === null) return false;
  const boss = inWorld(world).find((u) => u.kind === "boss");
  if (!boss?.alive) return false;
  const heroic = isHeroic(world);
  let changed = false;
  for (const rule of world.playbook?.mechanics ?? []) {
    if (rule.kind !== "heroism" || run.heroism?.[rule.id] !== undefined) continue;
    if (rule.difficulty && (rule.difficulty === "heroic") !== heroic) continue;
    if (rule.stage !== undefined && run.stage !== rule.stage) continue;
    if (rule.health !== undefined && boss.hp * 100 > rule.health * boss.maxHp) continue;
    const caster = casterOf(world, rule);
    if (!caster) continue;
    const info = spellInfo(HEROISM), radius = info.effects[0]!.radius;
    for (const u of inWorld(world)) {
      if (u.kind !== "player" || !u.alive || dist3(u.pos, u.z, caster.pos, caster.z) > radius) continue;
      if (u.auras.some((a) => a.spell === EXHAUSTION || a.spell === SATED)) continue;
      const list = (b.cast[u.id] ?? []).filter((r) => r.spell !== HEROISM);
      list.push({ spell: HEROISM, from: caster.id, at: world.time, until: world.time + info.cast.duration });
      b.cast[u.id] = list;
      applyAura(world, u, u, spellInfo(EXHAUSTION), world.time, unitRng(world, u));
    }
    (run.heroism ??= {})[rule.id] = world.time;
    (run.heroismReady ??= {})[caster.id] = world.time + info.cast.recovery;
    changed = true;
  }
  return changed;
}
