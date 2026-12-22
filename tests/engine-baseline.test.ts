// Combo trainer T2: the bot baseline (baseline.ts): the human's slot played by its bot on the same seed, to the attempt's end; and the
// worker's answer (answerBaseline): the page's locale required, never a fallback [Fable, 7 Dec 2026].
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld } from "../src/engine/world.ts";
import { answerBaseline, botBaseline, type BaselineRequest } from "../src/engine/baseline.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const book = (name: string) => JSON.parse(readFileSync(`server/playbooks/${name}.json`, "utf8")) as Playbook;

function requestFor(playbook: Playbook, slot: string, cls?: string): BaselineRequest {
  const human = buildScenario({ profile: "azerothcore", seed: 7, start: "pull", difficulty: "10n", playbook, controlled: slot, ...(cls ? { controlledClass: cls } : {}) });
  const me = inWorld(human.world).find((u) => u.ai.controlled)!;
  return { locale: "deDE", playbook, seed: 7, start: "pull", difficulty: "10n", profile: "azerothcore", unit: me.id, name: me.name, span: { from: 10000, to: 40000 } };
}

test("the bot baseline on the dummy: Valdris as a bot, his damage and diseases; deterministic and cloneable", () => {
  const request = requestFor(book("dummy"), "mt");
  const a = botBaseline(request), b = botBaseline(request);
  assert.deepEqual(a, b, "the same seed, the same run");
  assert.deepEqual(structuredClone(a), a, "plain data for the worker's message");
  assert.equal(a.name, "Valdris");
  assert.ok(a.output.damage > 0 && a.output.combatMs > 20000);
  assert.deepEqual(a.keptUp.map((k) => k.aura), [55095, 55078]);
  assert.ok(a.keptUp.every((k) => k.uptime > 0.5), JSON.stringify(a.keptUp));
  assert.throws(() => botBaseline({ ...request, name: "Durgur" }), /not Durgur/);
});

test("the bot baseline on Marrowgar: Khaonan heals", () => {
  const a = botBaseline(requestFor(book("marrowgar"), "healers", "druid"));
  assert.equal(a.name, "Khaonan");
  assert.ok(a.output.healing > 0);
  // Regrowth on the main tank (regrowth-main-tank) is the tank profile's and off since 684df9f; the raid profile's Regrowth goes to the hurt.
  assert.deepEqual(a.keptUp.map((k) => [k.aura, k.holder]), [[48441, "mainTank"], [48451, "mainTank"]]);
});

test("the worker's answer: the baseline for the page's locale; an unset or unknown locale is an error, never a fallback", () => {
  const request = requestFor(book("dummy"), "mt");
  const answer = answerBaseline(request);
  assert.ok(answer.ok);
  assert.deepEqual(answer.baseline, botBaseline(request));
  assert.deepEqual(answerBaseline({ ...request, locale: "enGB" }), answer, "the run does not depend on the language");
  const { locale: _, ...unset } = request;
  assert.deepEqual(answerBaseline(unset as BaselineRequest), { ok: false, error: "The bot baseline's locale must be enGB or deDE but is not set." });
  assert.deepEqual(answerBaseline({ ...request, locale: "enUS" as never }), { ok: false, error: "The bot baseline's locale must be enGB or deDE, not enUS." });
});

test("the worker's answer: a playbook without both languages is refused, as the page refuses it (playbook.ts requireWords)", () => {
  const request = requestFor(book("dummy"), "mt");
  const half = structuredClone(request.playbook);
  delete (half.slots[0]!.label as Partial<Record<string, string>>).deDE;
  const answer = answerBaseline({ ...request, playbook: half });
  assert.ok(!answer.ok && /need both enGB and deDE/.test(answer.error), JSON.stringify(answer));
});
