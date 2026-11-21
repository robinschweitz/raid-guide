// The boss modules by their playbook id. A playbook naming no module here is an error, never a default.

import type { BossModule } from "../boss.ts";
import { marrowgar } from "./marrowgar/index.ts";

export const BOSSES: Readonly<Record<string, BossModule>> = { marrowgar };

export function bossOf(id: string): BossModule {
  const module = BOSSES[id];
  if (!module) throw new Error(`no boss module "${id}" (src/engine/bosses/index.ts)`);
  return module;
}
