// Combo trainer T2 Task 8: the review panel's words (reviewWords.ts) in enGB and deDE, and that every spell they name is loaded (hudSpells).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { keptUpList, procList, type Review } from "../src/engine/review.ts";
import type { BotBaseline } from "../src/engine/baseline.ts";
import { usableSpellOf } from "../src/tactics/pageSpells.ts";
import { ACTION_BARS, hudSpells, serverError } from "../src/training/actionBar.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { REVIEW_WORDS, reviewModel, type ReviewNames } from "../src/training/reviewWords.ts";

const DK = ROTATIONS["deathknight:tank"]!;
const IT = 49909, HS = 55262, IBF = 48792, FF = 55095, BP = 55078, RS = 56815, WINDOW = 56817;
const NAMES: Record<string, Record<number, string>> = {
  enGB: { [IT]: "Icy Touch", [HS]: "Heart Strike", [IBF]: "Icebound Fortitude", [FF]: "Frost Fever", [BP]: "Blood Plague", [RS]: "Rune Strike" },
  deDE: { [IT]: "Eisige Berührung", [HS]: "Herzstoß", [IBF]: "Eisige Gegenwehr", [FF]: "Frostfieber", [BP]: "Blutseuche", [RS]: "Runenstoß" },
};
const names = (locale: "enGB" | "deDE"): ReviewNames => ({
  spell: (id) => { const n = NAMES[locale]![id]; if (!n) throw new Error(`no name ${id}`); return n; },
  error: (key) => `<${key}>`,
});
const output = (damage: number, casts: { spell: number; count: number }[]) =>
  ({ combatMs: 30000, damage, healing: 0, overheal: 0, taken: 60000, deaths: 0, result: null, casts });
const REVIEW: Review = {
  unit: 1, name: "Valdris", spec: "deathknight:tank", span: { from: 10000, to: 40000 }, died: null,
  agreement: { casts: 4, agreed: 3, exact: 3, fit: null, confusion: [{ advised: "icy-touch", spell: HS, off: false, count: 1 }], others: [{ spell: IBF, count: 1 }] },
  refusals: [],
  idle: { ms: 1500, combatMs: 12500 },
  procs: [{ aura: WINDOW, entry: "rune-strike", spell: RS, windows: 0, used: 0 }],
  keptUp: [{ aura: FF, holder: "aim", uptime: 0.96, lapses: 1 }, { aura: BP, holder: "aim", uptime: 0.9, lapses: 2 }],
  output: output(103680, [{ spell: HS, count: 10 }, { spell: IT, count: 3 }]),
};
const BOT: BotBaseline = { name: "Valdris", output: output(108000, [{ spell: HS, count: 11 }, { spell: IT, count: 3 }]), keptUp: [{ aura: FF, holder: "aim", uptime: 0.98, lapses: 0 }, { aura: BP, holder: "aim", uptime: 0.97, lapses: 0 }] };
const texts = (cells: { text: string }[][]) => cells.map((row) => row.map((c) => c.text));

test("the review in enGB: decisions, idle, procs, kept up, output and casts beside the bot", () => {
  const m = reviewModel("enGB", REVIEW, DK, { state: "done", baseline: BOT }, new Map([["SPELL_FAILED_NOT_READY", 2]]), names("enGB"));
  assert.equal(m.title, "Review of the attempt");
  const [decisions, idle, procs, kept, out, casts] = m.blocks;
  assert.deepEqual(decisions!.lines, ["Advised button pressed: 75 % (3 of 4 casts)", "Other casts (not in the rotation): Icebound Fortitude 1×", "Presses refused: 2, mostly <SPELL_FAILED_NOT_READY>"]);
  assert.deepEqual(texts(decisions!.rows), [["Icy Touch — my Frost Fever is not on the target (and none on its way)", "→ Heart Strike", "1×"]]);
  assert.deepEqual(idle!.lines, ["1.5 s (12 % of the fight)"]);
  assert.deepEqual(texts(procs!.rows), [["Rune Strike is usable → Rune Strike", "0 of 0 used"]]);
  assert.deepEqual(texts([kept!.head!]), [["", "You", "Valdris as a bot"]]);
  assert.deepEqual(texts(kept!.rows), [["Frost Fever — my target", "96 % (lapses: 1)", "98 %"], ["Blood Plague — my target", "90 % (lapses: 2)", "97 %"]]);
  assert.deepEqual(texts(out!.rows), [["Damage", "3,456", "3,600"], ["Damage taken", "2,000", "2,000"], ["Deaths", "0", "0"], ["Result", "not decided", "not decided"]]);
  assert.equal(out!.lines[0], REVIEW_WORDS.enGB.divergence);
  assert.deepEqual(texts(casts!.rows), [["Heart Strike", "20.0", "22.0"], ["Icy Touch", "6.0", "6.0"]]);
});

test("the review in deDE; the bot's column while it is computed and when it failed", () => {
  const m = reviewModel("deDE", REVIEW, DK, { state: "computing" }, new Map(), names("deDE"));
  const [decisions, idle, , kept, out] = m.blocks;
  assert.equal(m.title, "Auswertung des Versuchs");
  assert.deepEqual(decisions!.lines, ["Empfohlene Taste gedrückt: 75 % (3 von 4 Zaubern)", "Andere Zauber (nicht in der Rotation): Eisige Gegenwehr 1×"]);
  assert.deepEqual(texts(decisions!.rows), [["Eisige Berührung — Frostfieber von mir ist nicht auf dem Ziel (und keiner unterwegs)", "→ Herzstoß", "1×"]]);
  assert.deepEqual(idle!.lines, ["1,5 s (12 % des Kampfes)"]);
  assert.deepEqual(texts(kept!.rows)[0], ["Frostfieber — mein Ziel", "96 % (Lücken: 1)", "…"]);
  assert.deepEqual(texts(out!.rows)[0], ["Schaden", "3.456", "…"]);
  assert.deepEqual(out!.lines, [REVIEW_WORDS.deDE.divergence, REVIEW_WORDS.deDE.computing]);
  const failed = reviewModel("deDE", REVIEW, DK, { state: "failed", error: "x" }, new Map(), names("deDE"));
  assert.equal(failed.blocks[4]!.lines[1], "der Lauf des Bots ist fehlgeschlagen: x");
});

test("a healer's decisions: fit first, the exact pick beside; overheal; the server's refusals by the client's key", () => {
  const DRUID = ROTATIONS["druid:healer"]!;
  const healer: Review = { ...REVIEW, spec: "druid:healer", agreement: { ...REVIEW.agreement, fit: 4, exact: 2, confusion: [], others: [] },
    refusals: [{ spell: HS, reason: "cooldown", count: 3 }], output: { ...REVIEW.output, damage: 0, healing: 90000, overheal: 10000 } };
  const m = reviewModel("enGB", healer, DRUID, { state: "computing" }, new Map(), names("enGB"));
  assert.deepEqual(m.blocks[0]!.lines, ["Fits the advice (spell and target): 100 % (4 of 4 casts)", "Exactly the advised target: 50 % (2 of 4 casts)", `Presses refused: 3, mostly <${serverError("cooldown", HS)}>`]);
  assert.deepEqual(texts(m.blocks[4]!.rows).slice(0, 2), [["Effective healing", "3,000", "…"], ["Overheal", "10 %", "…"]]);
});

test("every spell the review names for a spec is loaded: its kit, its kept-up auras, its procs' spells and their conditions' client spells", () => {
  for (const spec of Object.keys(ACTION_BARS)) {
    const rotation = ROTATIONS[spec];
    if (!rotation) continue;
    const loaded = new Set(hudSpells(bossOf("dummy"), spec));
    const named = [...KITS[spec]!, ...keptUpList(rotation).map((k) => k.aura), ...procList(rotation).flatMap((p) => [p.spell, usableSpellOf(p.aura) ?? p.aura])];
    for (const spell of named) assert.ok(loaded.has(spell), `${spec}: spell ${spell} is not loaded`);
  }
});

test("his death, plainly, with its time, beside every figure it shortens: idle, kept up, output [Fable, 7 Dec 2026, Q3 (a)]", () => {
  const dead: Review = { ...REVIEW, died: 35250, output: { ...REVIEW.output, deaths: 1 } };
  const en = reviewModel("enGB", dead, DK, { state: "done", baseline: BOT }, new Map(), names("enGB"));
  const de = reviewModel("deDE", dead, DK, { state: "computing" }, new Map(), names("deDE"));
  for (const [m, line] of [[en, "You died 25.3 s into the attempt: this figure ends there."], [de, "Du bist nach 25,3 s des Versuchs gestorben: diese Zahl endet dort."]] as const) {
    const [decisions, idle, procs, kept, out, casts] = m.blocks;
    assert.equal(idle!.lines.at(-1), line);
    assert.equal(kept!.lines.at(-1), line);
    assert.ok(out!.lines.includes(line));
    for (const other of [decisions!, procs!, casts!]) assert.ok(!other.lines.includes(line), `${other.title}: his death does not shorten it`);
  }
  assert.ok(!reviewModel("enGB", REVIEW, DK, { state: "done", baseline: BOT }, new Map(), names("enGB")).blocks.some((b) => b.lines.some((l) => l.startsWith("You died"))));
});
