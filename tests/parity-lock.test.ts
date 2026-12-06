import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lockHolder, releaseLock, takeLock } from "../tools/parity-lock.ts";

const at = () => join(mkdtempSync(join(tmpdir(), "lock-test-")), "wotlk-reference.lock");
test("take, hold, release", () => {
  const path = at();
  takeLock("S7b Task 8", "F:/wotlk-web", path);
  assert.equal(lockHolder(path)!.task, "S7b Task 8");
  releaseLock("F:/wotlk-web", path);
  assert.equal(lockHolder(path), undefined);
});
test("another worktree is refused, naming the holder", () => {
  const path = at();
  takeLock("S7b Task 8", "F:/wotlk-web", path);
  assert.throws(() => takeLock("S9b Task 3", "F:/wotlk-web-frostdk", path), /held by F:\/wotlk-web \(S7b Task 8/);
  assert.throws(() => releaseLock("F:/wotlk-web-frostdk", path), /held by F:\/wotlk-web/);
});
test("a stale lock of another worktree is not taken over, however old (S7b Q4)", () => {
  const path = at();
  writeFileSync(path, JSON.stringify({ worktree: "F:/wotlk-web-frostdk", task: "S9b Task 3", since: "2020-01-01T00:00:00.000Z", pid: 1 }));
  assert.throws(() => takeLock("S7b Task 8", "F:/wotlk-web", path), /S9b Task 3, since 2020-01-01/);
  assert.equal(lockHolder(path)!.worktree, "F:/wotlk-web-frostdk");
});
test("the same worktree may take it again (a resumed capture)", () => {
  const path = at();
  takeLock("S7b Task 8", "F:/wotlk-web", path);
  assert.doesNotThrow(() => takeLock("S7b Task 8 resumed", "F:/wotlk-web", path));
});
