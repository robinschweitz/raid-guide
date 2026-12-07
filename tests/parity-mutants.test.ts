// The deliberate engine errors of tools/parity-mutants.ts (stage S2b Task 14, S3b Task 12) still apply to the current source: each
// text occurs exactly once in its file, so a later change to the rule shows here instead of as a mutant that silently stops
// applying. The mutants themselves run with `node tools/parity-mutants.ts` (on a copy of the tree, minutes).

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { MUTANTS, SUITES, applyMutant } from "../tools/parity-mutants.ts";

for (const m of MUTANTS) {
  test(`mutant [${m.suite}] "${m.name}" applies to the current source exactly once`, () => {
    const text = readFileSync(m.file, "utf8");
    assert.equal(text.split(m.find).length - 1, 1, `${m.file}: "${m.find}"`);
    assert.notEqual(applyMutant(text, m), text);
    assert.ok(m.expectedSurvivor !== undefined || m.fails.length > 0, "a mutant names the files that must fail, or why none can");
    for (const f of m.fails) {
      assert.ok(SUITES[m.suite].includes(f), `${f} is one of the parity files its suite (${m.suite}) runs`);
      assert.ok(existsSync(f), f);
    }
    // killedBy: a unit test file for a rule the captures cannot see, so only with an expected survivor, and no parity file.
    if (m.killedBy !== undefined) {
      assert.ok(m.expectedSurvivor !== undefined, "killedBy belongs to an expected survivor");
      assert.ok(existsSync(m.killedBy) && !Object.values(SUITES).flat().includes(m.killedBy), m.killedBy);
    }
  });
}

test("the mutants have distinct names", () => {
  assert.equal(new Set(MUTANTS.map((m) => m.name)).size, MUTANTS.length);
});

test("every suite's parity files exist, and each suite has its mutants", () => {
  for (const [suite, files] of Object.entries(SUITES)) {
    for (const f of files) assert.ok(existsSync(f), f);
    assert.ok(MUTANTS.some((m) => m.suite === suite), suite);
  }
  assert.equal(MUTANTS.filter((m) => m.suite === "druid").length, 21);
  assert.equal(MUTANTS.filter((m) => m.suite === "frostdk").length, 8);
});
