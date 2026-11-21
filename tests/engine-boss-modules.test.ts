import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOSSES, bossOf } from "../src/engine/bosses/index.ts";
import type { Condition } from "../src/engine/conditions.ts";
import type { BossModule } from "../src/engine/boss.ts";
import type { Playbook } from "../src/engine/playbook.ts";

test("the registry finds a boss by its playbook id and refuses an unknown one", () => {
  assert.equal(bossOf("marrowgar").id, "marrowgar");
  assert.throws(() => bossOf("nobody"), /no boss module "nobody"/);
  for (const [id, module] of Object.entries(BOSSES)) assert.equal(module.id, id);
});

function names(c: Condition, module: BossModule, out: string[]): void {
  if ("all" in c) c.all.forEach((each) => names(each, module, out));
  else if ("any" in c) c.any.forEach((each) => names(each, module, out));
  else if ("not" in c) names(c.not, module, out);
  else if ("casting" in c && module.spells[c.casting] === undefined) out.push(`spell ${c.casting}`);
  else if ("aura" in c && module.spells[c.aura] === undefined) out.push(`spell ${c.aura}`);
  else if ("ended" in c && module.spells[c.ended] === undefined) out.push(`spell ${c.ended}`);
  else if ("timer" in c && module.timers[c.timer] === undefined) out.push(`timer ${c.timer}`);
  else if ("counter" in c && module.counters[c.counter] === undefined) out.push(`counter ${c.counter}`);
}

test("every module's triggers name only declared spells, timers and counters; starts hold known triggers", () => {
  for (const module of Object.values(BOSSES)) {
    const missing: string[] = [];
    for (const trigger of module.triggers) names(trigger.when, module, missing);
    for (const start of module.starts) if (start.holds && !module.triggers.some((t) => t.id === start.holds)) missing.push(`start ${start.id} holds ${start.holds}`);
    assert.deepEqual(missing, [], module.id);
  }
});

test("every phase of a stored playbook names an engine trigger or one of its boss's", () => {
  const book = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  const module = bossOf(book.boss);
  const known = new Set(["normal", "countdown", "pull", ...module.triggers.map((t) => t.id)]);
  assert.deepEqual(book.phases.filter((p) => !known.has(p.when)).map((p) => p.id), []);
});
