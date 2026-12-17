// Each member's received buffs and sheet numbers in a run's build, against the old fixed set (specs.ts RAID_BUFFS), and the boss debuffs
// (S5a4): the evidence the declared golden steps explain their differences with (docs/superpowers/plans/2026-12-02-raid-buffs-s5a3-s5a4.md).
//   node tools/raid-buffs.ts [--playbook server/playbooks/marrowgar.json] [--difficulty 10n] [--start pull]

import { readFileSync } from "node:fs";
import { buildScenario, type Start } from "../src/engine/scenario.ts";
import { sheetMemo } from "../src/engine/character/sheet.ts";
import { receivedInput } from "../src/engine/character/received.ts";
import { RAID_BUFFS, specKeyOf } from "../src/engine/character/specs.ts";
import { recordOf } from "../src/engine/spells/data.ts";
import { missingProvisions } from "../src/engine/raidBuffs.ts";
import type { World } from "../src/engine/types.ts";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1]! : d; };
const playbook = JSON.parse(readFileSync(arg("playbook", "tests/golden/marrowgar.playbook.json"), "utf8"));
const { world } = buildScenario({ profile: "rising-gods", playbook, start: arg("start", "pull") as Start, difficulty: arg("difficulty", "10n") as World["difficulty"], seed: 1 });
const name = (id: number) => `${recordOf(id)?.name ?? "?"} ${id}`;
const NUMBERS = ["maxHealth", "maxMana", "armor", "attackPower", "rangedAttackPower", "spellPower", "healingPower", "meleeCrit", "spellCrit", "meleeHaste", "spellHaste", "realDodge", "realParry", "mp5Casting"] as const;
for (const u of world.units.filter((x) => x.kind === "player")) {
  const own = u.sheet!.input;
  const old = sheetMemo(receivedInput(own, RAID_BUFFS.map((spell) => ({ spell, from: null }))));
  const got = (u.received ?? []).map((r) => `${name(r.spell)}${r.from === null ? "" : ` from ${world.units[r.from]!.name}`}${r.mask !== undefined ? ` mask ${r.mask}` : ""}`);
  console.log(`${u.name} (${specKeyOf(u)}, group ${u.group})`);
  console.log(`  received: ${got.join("; ") || "(none)"}`);
  console.log(`  lost from the fixed set: ${RAID_BUFFS.filter((s) => !(u.received ?? []).some((r) => r.spell === s) && !u.sheet!.auras.includes(s)).map(name).join("; ") || "(none)"}`);
  for (const k of NUMBERS) { const a = old[k] as number, b = u.sheet![k] as number; if (Math.abs(a - b) > 1e-9) console.log(`  ${k}: ${a.toFixed(2)} → ${b.toFixed(2)}`); }
  for (const [i, stat] of ["strength", "agility", "stamina", "intellect", "spirit"].entries()) if (old.stats[i] !== u.sheet!.stats[i]) console.log(`  ${stat}: ${old.stats[i]} → ${u.sheet!.stats[i]}`);
  for (const hand of ["mainHand", "offHand"] as const) { const a = old[hand]?.swing, b = u.sheet![hand]?.swing; if (a !== b) console.log(`  ${hand} swing: ${a} → ${b}`); }
}
for (const c of world.units.filter((x) => x.kind !== "player" && x.auras.length)) console.log(`${c.name}: ${c.auras.map((a) => `${name(a.spell)} from ${world.units[a.source]?.name ?? a.source}`).join("; ")}`);
// What S5a does not build for this raid [Fable, 2 Dec 2026].
const missing = missingProvisions(world);
console.log(`not built: ${missing.map((m) => `${world.units[m.owner]!.name}: ${name(m.spell)} (${m.why})`).join("; ") || "(none)"}`);
