// The AzerothCore reference server is shared by the worktrees (owner, 6 Dec 2026; Fable's rules "Parallel branches": captures,
// reference characters and playerbots.conf changes are serialized and restored). A capture tool takes this lock in its setup and its
// restore releases it. The lock is a file in the OS temp folder, shared by every worktree on this machine. It is a guard, not a
// queue: a refused take is an error for the controller. A lock of another worktree is never taken over, however old (Fable, 6 Dec
// 2026, S7b Q4): the error names the holder, and a stale lock is released by hand.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export interface Lock { worktree: string; task: string; since: string; pid: number }
export const LOCK_PATH = join(tmpdir(), "wotlk-reference.lock");
const norm = (p: string) => resolve(p).replace(/\\/g, "/").toLowerCase();

export function lockHolder(path = LOCK_PATH): Lock | undefined {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as Lock : undefined;
}
export function takeLock(task: string, worktree = process.cwd(), path = LOCK_PATH): void {
  const held = lockHolder(path);
  if (held && norm(held.worktree) !== norm(worktree)) throw new Error(`the reference server is held by ${held.worktree} (${held.task}, since ${held.since})`);
  writeFileSync(path, `${JSON.stringify({ worktree, task, since: new Date().toISOString(), pid: process.pid } satisfies Lock)}\n`);
}
export function releaseLock(worktree = process.cwd(), path = LOCK_PATH): void {
  const held = lockHolder(path);
  if (!held) return;
  if (norm(held.worktree) !== norm(worktree)) throw new Error(`the reference server is held by ${held.worktree} (${held.task}), not by ${worktree}`);
  rmSync(path);
}
