// The boss modules by their playbook id. A playbook naming no module here is an error, never a default.

import type { BossModule } from "../boss.ts";
import type { Unit, World } from "../types.ts";
import { marrowgar } from "./marrowgar/index.ts";
import { deathwhisper } from "./deathwhisper/index.ts";
import { saurfang } from "./saurfang/index.ts";
import { festergut } from "./festergut/index.ts";
import { rotface } from "./rotface/index.ts";
import { putricide } from "./putricide/index.ts";
import { councilModule as council } from "./council/index.ts";
import { lanathelModule as lanathel } from "./lanathel/index.ts";
import { valithriaModule as valithria } from "./valithria/index.ts";
import { sindragosaModule as sindragosa } from "./sindragosa/index.ts";
import { lichkingModule as lichking } from "./lichking/index.ts";
import { halionModule as halion } from "./halion/index.ts";
import { gunshipModule as gunship } from "./gunship/index.ts";
import { dummy } from "./dummy/index.ts";
import { attackHooks, bossHooks, charmTables, damageHooks, deathHooks, doneHooks, overHooks, sightHooks } from "../hooks.ts";
import { RAID_MECHANICS } from "../raidMechanics.ts";
import { DIVINE_SACRIFICE, HEROISM, PAIN_SUPPRESSION, POWER_INFUSION } from "../character/providers.ts";

/**
 * Every module carries the engine-wide mechanic kinds (raidMechanics.ts RAID_MECHANICS, S5b) and their icons (Heroism, Divine Sacrifice, and
 * since S7c1 Power Infusion and Pain Suppression); a module's own kind of the same id wins.
 */
const withRaidRules = (m: BossModule): BossModule => ({
  ...m, mechanics: { ...RAID_MECHANICS, ...m.mechanics },
  show: { ...m.show, icons: { heroism: HEROISM, divineSacrifice: DIVINE_SACRIFICE, powerInfusion: POWER_INFUSION, painSuppression: PAIN_SUPPRESSION, ...m.show.icons } },
});
export const BOSSES: Readonly<Record<string, BossModule>> = Object.fromEntries(Object.entries({ marrowgar, deathwhisper, saurfang, festergut, rotface, putricide, council, lanathel, valithria, sindragosa, lichking, halion, gunship, dummy }).map(([k, m]) => [k, withRaidRules(m)]));

// Their hooks into the engine's rules (hooks.ts): set once, as the registry is loaded.
for (const module of Object.values(BOSSES)) {
  if (module.hooks?.damage) damageHooks[module.id] = module.hooks.damage;
  if (module.hooks?.attacked) attackHooks[module.id] = module.hooks.attacked;
  if (module.hooks?.died) deathHooks[module.id] = module.hooks.died;
  if (module.hooks?.done) doneHooks[module.id] = module.hooks.done;
  if (module.inSight) sightHooks[module.id] = module.inSight;
  if (module.over) overHooks[module.id] = module.over;
  if (module.bossFor) bossHooks[module.id] = module.bossFor;
  charmTables[module.id] = module; // the module itself: its charms read live, as friendly.ts charmerOf reads them through bossOf
}

/** Whether the boss has a talk before his fight or an ending after it (scene.ts). */
export const hasScenes = (id: string): boolean => { const m = bossOf(id); return (m.intro !== undefined && (typeof m.intro === "function" || m.intro.length > 0)) || m.outro !== undefined; };

export function bossOf(id: string): BossModule {
  const module = BOSSES[id];
  if (!module) throw new Error(`no boss module "${id}" (src/engine/bosses/index.ts)`);
  return module;
}

/** Whether a module aura leaves this player no spells of his own (impaled, in the tear gas, driving the Mutated Abomination): no rule asks him for one. */
export const incapacitated = (world: World, unit: Unit): boolean => world.boss !== undefined && bossOf(world.boss).incapacitating.some((spell) => unit.auras.some((a) => a.spell === spell));
