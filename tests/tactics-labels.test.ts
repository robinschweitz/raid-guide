import { test } from "node:test";
import assert from "node:assert/strict";
import { LABELS, formatNumber, whyText } from "../src/tactics/labels.ts";

const DE = { spell: () => "Eisflamme", unit: () => "Knochenstachel", rule: () => "Stachel außerhalb des Stacks" };
const EN = { spell: () => "Coldflame", unit: () => "Bone Spike", rule: () => "Spikes outside the stack" };

test("an order's reason reads in the page's language, with its numbers in that language's way", () => {
  const { enGB, deDE } = LABELS;
  assert.equal(whyText(deDE, { kind: "boss", distance: 4.6, angle: 180 }, DE), "4,6 m vom Boss bei 180°");
  assert.equal(whyText(enGB, { kind: "boss", distance: 4.6, angle: 180 }, EN), "4.6 yd from the boss at 180°");
  assert.equal(whyText(deDE, { kind: "fixed", x: -424.4, y: 2211.3, zone: 69146 }, DE), "fester Platz x -424,4 · y 2211,3, Eisflamme am Platz");
  assert.equal(whyText(deDE, { kind: "pull" }, DE), "knapp außerhalb der Aggroreichweite des Bosses");
  assert.equal(whyText(deDE, { kind: "hold", off: 12.345 }, DE), "holt den Boss auf den Platz zurück (12,3 m entfernt)");
  assert.equal(whyText(enGB, { kind: "spread", radius: 8, place: 2, of: 3 }, EN), "spread 8 yd, place 2 of 3");
  assert.equal(whyText(deDE, { kind: "rule", rule: "far-spikes", unit: "spike" }, DE), "Regel „Stachel außerhalb des Stacks“: geht zu einem Knochenstachel, den sie von ihrem Platz aus nicht trifft");
  assert.equal(formatNumber(deDE, 47.6, 1, true), "47,6");
  assert.equal(formatNumber(enGB, 2211, 1, true), "2211.0");
});

test("both locales have every label; the engine's triggers here, every playbook trigger described by the engine or its boss", async () => {
  const { enGB, deDE } = LABELS;
  assert.deepEqual(Object.keys(deDE).sort(), Object.keys(enGB).sort());
  assert.deepEqual(Object.keys(deDE.triggers).sort(), Object.keys(enGB.triggers).sort());
  for (const when of ["countdown", "pull", "normal"]) assert.ok(enGB.triggers[when] && deDE.triggers[when], when);
  const { readFileSync } = await import("node:fs");
  const { bossOf } = await import("../src/engine/bosses/index.ts");
  const book = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as { boss: string; phases: { when: string }[] };
  const module = bossOf(book.boss);
  for (const { when } of book.phases) assert.ok(enGB.triggers[when] || module.triggers.find((t) => t.id === when)?.label.enGB, when);
});

test("the playbook's names and notes are in both languages; a plain string or a missing half is refused", async () => {
  const { readFileSync } = await import("node:fs");
  const { missingWords, requireWords } = await import("../src/engine/playbook.ts");
  const book = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8"));
  assert.deepEqual(missingWords(book), []);
  assert.equal(book.slots.find((s: { id: string }) => s.id === "mt").label.deDE, "Haupttank");
  const broken = structuredClone(book);
  broken.slots[0].label = "Main tank";
  broken.phases[0].places.mt.notes = { enGB: "Taunt him at 0." };
  assert.deepEqual(missingWords(broken), ["slots.mt.label", `phases.${book.phases[0].id}.places.mt.notes`]);
  assert.throws(() => requireWords(broken), /enGB and deDE/);
});

test("every boss text and name the training page shows has both languages", async () => {
  const { readFileSync } = await import("node:fs");
  const texts = JSON.parse(readFileSync("src/engine/bosses/marrowgar/texts.json", "utf8")) as { names: Record<string, { enGB: string; deDE: string }>; texts: { enGB: string; deDE: string }[] };
  for (const [entry, name] of Object.entries(texts.names)) assert.ok(name.enGB && name.deDE, entry);
  for (const text of texts.texts) assert.ok(text.enGB && text.deDE, JSON.stringify(text));
});

test("the rotation's labels have every key in both languages", () => {
  const { enGB, deDE } = LABELS;
  const keys = (o: object): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === "object" && v !== null ? keys(v).map((x) => `${k}.${x}`) : [k])).sort();
  assert.deepEqual(keys(deDE.rotation), keys(enGB.rotation));
  // S2c1 Task 9: the health condition, its form kind and the queued trace item.
  for (const l of [enGB, deDE]) for (const key of ["conds.healthBelow", "kinds.health", "traceQueued"]) assert.ok(keys(l.rotation).includes(key), key);
  assert.deepEqual([enGB.rotation.conds.healthBelow, enGB.rotation.kinds.health, enGB.rotation.traceQueued], ["my health is below {n} %", "My health", "already waiting for the next swing"]);
  assert.deepEqual([deDE.rotation.conds.healthBelow, deDE.rotation.kinds.health, deDE.rotation.traceQueued], ["mein Leben ist unter {n} %", "Mein Leben", "wartet schon auf den nächsten Schlag"]);
});

test("the refusals for runes and runic power have their own trace words (S2c2 Task 2); every CastRefusal has words in both locales", () => {
  const { enGB, deDE } = LABELS;
  assert.deepEqual(Object.keys(deDE.rotation.refusals).sort(), Object.keys(enGB.rotation.refusals).sort());
  assert.deepEqual([enGB.rotation.refusals.runes, enGB.rotation.refusals.runicPower, enGB.rotation.refusals.power], ["not enough runes", "not enough runic power", "not enough mana"]);
  assert.deepEqual([deDE.rotation.refusals.runes, deDE.rotation.refusals.runicPower, deDE.rotation.refusals.power], ["nicht genug Runen", "nicht genug Runenmacht", "nicht genug Mana"]);
});

// S3c1 Task 5: the heal pool's words, a word for each member set (the groups through {n}) in both languages.
test("the heal pool's labels name every member set in both languages", async () => {
  const { HEAL_POOL_MEMBERS } = await import("../src/engine/healTarget.ts");
  for (const l of [LABELS.enGB, LABELS.deDE]) {
    for (const member of HEAL_POOL_MEMBERS) {
      const word = member.startsWith("group:") ? l.healPool.members.group.replace("{n}", member.slice(6)) : l.healPool.members[member as "mainTank" | "tanks" | "raid"];
      assert.ok(word && !word.includes("{"), member);
    }
    for (const key of ["field", "notSet", "profile", "lastStays", "hint"] as const) assert.ok(l.healPool[key], key);
    assert.ok(l.healPool.members.group.includes("{n}") && l.healPool.profile.includes("{profile}"));
  }
  assert.deepEqual(Object.keys(LABELS.deDE.healPool.members).sort(), Object.keys(LABELS.enGB.healPool.members).sort());
});

// S3c1 Task 6: the editor's words for the entry's target and profile, the HoT and members kinds.
test("the rotation's target, profile and HoT words in both languages", async () => {
  const { ENTRY_TARGETS } = await import("../src/engine/rotation.ts");
  for (const l of [LABELS.enGB, LABELS.deDE]) {
    for (const t of ["aim", ...ENTRY_TARGETS] as const) assert.ok(l.rotation.targets[t], t);
    for (const p of ["both", "raid", "tank"] as const) assert.ok(l.rotation.profiles[p], p);
    assert.ok(l.rotation.kinds.hot && l.rotation.kinds.members && l.rotation.compares.stacksBelow && l.rotation.countField && l.rotation.at.includes("{target}"));
    assert.ok(l.rotation.problems.count);
  }
  assert.deepEqual([LABELS.enGB.rotation.kinds.hot, LABELS.enGB.rotation.at, LABELS.deDE.rotation.compares.stacksBelow], ["My HoT on the target", "at {target}", "weniger Stapel als"]);
});
