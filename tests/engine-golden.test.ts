import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GOLDEN_FILE, goldenHashes, goldenPlaybook } from "../tools/golden.ts";

test("the 36 Marrowgar reference runs keep their hashes (node tools/golden.ts)", () => {
  const stored = JSON.parse(readFileSync(GOLDEN_FILE, "utf8")) as { hashes: Record<string, string> };
  const now = goldenHashes(goldenPlaybook());
  const changed = Object.keys(stored.hashes).filter((run) => now[run] !== stored.hashes[run]);
  assert.deepEqual(changed, [], `runs whose hash changed: ${changed.join(", ")}`);
  assert.equal(Object.keys(now).length, 36);
});
