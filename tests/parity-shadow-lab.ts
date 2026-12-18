// The Shadow Priest's lab for the reference comparisons (docs/superpowers/plans/2026-12-18-shadow-priest-b.md): an engine world with
// Paritysha (a runner caster) and the two dummies, carrying the view's state at a logged row (her sheet with the held fold, her auras,
// the targets' auras of hers), where the engine's own code makes an aura's amounts (auras.ts applyAura: CalculateAmount, the done bonus,
// the periodic data and crit chance) and a triggered spell's events (cast.ts castTriggered).
import { addUnit, createWorld } from "../src/engine/world.ts";
import type { Aura, Unit, World } from "../src/engine/types.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { createRng } from "../src/engine/rng.ts";
import { DUMMY_LEVEL, type ShaView } from "./parity-shadow-view.ts";

export interface ShaLab { world: World; priest: Unit; units: Map<string, Unit> }

/** A lab at row i of the view: the priest and both dummies as the view holds them just before it. */
export function labAt(view: ShaView, i: number, seed = 1): ShaLab {
  const world = createWorld({ profile: "azerothcore", seed, difficulty: "10n" });
  world.boss = "marrowgar";
  world.combatStart = 0;
  const p = view.priestAt(i);
  const priest = addUnit(world, { kind: "player", name: "Paritysha", cls: "priest", role: "ranged", pos: p.pos, facing: p.facing, maxHp: p.sheet!.maxHealth, sheet: view.sheet });
  enableCaster(priest, 0, world);
  // The view's sheet (the capture's buffs, Inner Fire among them as the reference character held it) and auras replace the runner's own.
  priest.sheet = p.sheet!;
  priest.auras = p.auras.map((a) => ({ ...a, source: priest.id }));
  const units = new Map<string, Unit>([[view.player, priest]]);
  for (const g of [view.A, view.B]) {
    const u = view.unitAt(g, i);
    const unit = addUnit(world, { kind: "boss", name: u.name, level: DUMMY_LEVEL, pos: u.pos, maxHp: 50_000_000, combatReach: u.combatReach });
    unit.auras = u.auras.map((a): Aura => ({ ...a, source: priest.id }));
    units.set(g, unit);
  }
  priest.target = units.get(view.A)!.id;
  return { world, priest, units };
}

/** The aura of `spell` the engine puts on `target` at row i (the priest's old one taken off first): its amounts and periodic data. */
export function auraAt(view: ShaView, i: number, spell: number, target: string): Aura {
  const lab = labAt(view, i);
  const unit = lab.units.get(target)!;
  unit.auras = unit.auras.filter((a) => a.spell !== spell);
  return applyAura(lab.world, lab.priest, unit, spellInfo(spell), 0, createRng(1));
}

/** The events the priest's triggered cast of `spell` at `target` with these base points makes in a lab at row i. */
export function triggeredAt(view: ShaView, i: number, spell: number, target: string, amounts: Record<number, number>) {
  const lab = labAt(view, i);
  const before = lab.world.events.length;
  castTriggered(lab.world, lab.priest, lab.units.get(target)!, spell, 0, { amounts });
  return { lab, events: lab.world.events.slice(before) };
}
