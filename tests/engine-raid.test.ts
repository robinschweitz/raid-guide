import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import { CLASS_ROLES, DEFAULT_RAID, raidOf } from "../src/engine/raid.ts";
import { simulate } from "../src/engine/recording.ts";

const saurfang = (): Playbook => JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;

test("without a raid of its own a playbook has the ten of before", () => {
  const book = saurfang();
  delete book.raid;
  assert.deepEqual(raidOf(book).map((m) => m.name), ["Valdris", "Durgur", "Stalorent", "Khaonan", "Almaamanar", "Ocnan", "Teresa", "Stellena", "Kalexand", "Yegos"]);
  assert.equal(DEFAULT_RAID.length, 10);
});

test("a raid is checked: WotLK's class-role pairs only, a tank, unique names, at most ten", () => {
  const book = saurfang();
  const ok = DEFAULT_RAID.map((m) => ({ ...m }));
  book.raid = ok.map((m, i) => (i === 0 ? { ...m, cls: "mage" } : m));
  assert.throws(() => raidOf(book), /mage.*tank/);
  book.raid = ok.map((m) => (m.role === "tank" ? { ...m, role: "melee" as const } : m));
  assert.throws(() => raidOf(book), /no tank/);
  book.raid = ok.map((m, i) => (i === 1 ? { ...m, name: ok[0]!.name } : m));
  assert.throws(() => raidOf(book), /twice/);
  book.raid = [...ok, { name: "Elfter", cls: "rogue", role: "melee" }];
  assert.throws(() => raidOf(book), /at most 10/);
  book.raid = ok.map((m, i) => (i === 5 ? { ...m, cls: "rogue" } : m));
  assert.throws(() => raidOf(book), /rogue.*hunter/);
  assert.deepEqual(CLASS_ROLES["hunter"], ["hunter"]);
});

test("a run uses the playbook's raid: three healers, a warrior tank; the groups take them by role", () => {
  const book = saurfang();
  book.raid = DEFAULT_RAID.map((m) => (m.name === "Teresa" ? { name: "Lumira", cls: "shaman", role: "healer" as const } : m.name === "Durgur" ? { name: "Brakk", cls: "warrior", role: "tank" as const } : { ...m }));
  const r = simulate({ profile: "azerothcore", playbook: book, seed: 1, start: "pull", difficulty: "10n", seconds: 2 });
  const players = r.frames[0]!.units.filter((u) => u.kind === "player");
  assert.equal(players.length, 10);
  assert.deepEqual(players.filter((u) => u.slot === "healers").map((u) => u.name).sort(), ["Khaonan", "Lumira", "Stalorent"]);
  assert.equal(players.find((u) => u.name === "Brakk")!.slot, "ot");
  assert.equal(players.find((u) => u.name === "Brakk")!.cls, "warrior");
});

test("every class-role pair has its gear and a look of a race its class may have; the ten keep theirs", async () => {
  const { GEAR } = await import("../src/training/Gear.ts");
  const { CLASS_RACES, LOOKS, lookFor } = await import("../src/training/Looks.ts");
  for (const [cls, roles] of Object.entries(CLASS_ROLES)) for (const role of roles) assert.ok(GEAR[`${cls}:${role}`], `${cls}:${role}`);
  for (const m of DEFAULT_RAID) assert.deepEqual(lookFor(m.name, m.cls), LOOKS[m.name]);
  for (const cls of Object.keys(CLASS_ROLES)) assert.ok(CLASS_RACES[cls]!.includes(lookFor("Lumira", cls).race), cls);
  assert.deepEqual(lookFor("Lumira", "shaman"), lookFor("Lumira", "shaman"));
});

test("each player has its own random stream from the seed and its id: the same for the same run, apart from the others'", async () => {
  const { unitRng, next } = await import("../src/engine/rng.ts");
  const a = { id: 3 }, b = { id: 3 }, c = { id: 4 };
  const xs = [next(unitRng({ seed: 7 }, a)), next(unitRng({ seed: 7 }, a))];
  assert.deepEqual([next(unitRng({ seed: 7 }, b)), next(unitRng({ seed: 7 }, b))], xs);
  assert.notEqual(next(unitRng({ seed: 7 }, c)), xs[0]);
  const book = saurfang();
  book.raid = DEFAULT_RAID.map((m) => ({ ...m, spec: "nonsense" }));
  assert.throws(() => raidOf(book), /no spec "nonsense"/);
});
