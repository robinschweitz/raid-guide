// The boss modules by their playbook id. A playbook naming no module here is an error, never a default.

import type { BossModule } from "../boss.ts";
import { marrowgar } from "./marrowgar/index.ts";
import { deathwhisper } from "./deathwhisper/index.ts";
import { saurfang } from "./saurfang/index.ts";
import { dummy } from "./dummy/index.ts";
import { attackHooks, damageHooks, deathHooks } from "../hooks.ts";

export const BOSSES: Readonly<Record<string, BossModule>> = { marrowgar, deathwhisper, saurfang, dummy };

// Their hooks into the engine's rules (hooks.ts): set once, as the registry is loaded.
for (const module of Object.values(BOSSES)) {
  if (module.hooks?.damage) damageHooks[module.id] = module.hooks.damage;
  if (module.hooks?.attacked) attackHooks[module.id] = module.hooks.attacked;
  if (module.hooks?.died) deathHooks[module.id] = module.hooks.died;
}

export function bossOf(id: string): BossModule {
  const module = BOSSES[id];
  if (!module) throw new Error(`no boss module "${id}" (src/engine/bosses/index.ts)`);
  return module;
}
