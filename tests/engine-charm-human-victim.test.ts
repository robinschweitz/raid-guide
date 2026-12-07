// Charmed runners Task 13b [Fable, 7 Dec 2026]: the human as the charm AI's victim. Stunned (Hammer of Justice 10308) or rooted (Entangling
// Roots 53308) his mover follows the engine's place (inputs.ts movedBy "held": SMSG_FORCE_MOVE_ROOT, U l.14102–14120, l.14179–14181); feared
// (Psychic Scream 10890) the server's flee moves him ("flee", U l.14013–14022); his presses still go out and the server refuses them with its
// own result through castFailed (S7c2), whose GlobalStrings text the HUD shows: SPELL_FAILED_STUNNED, SPELL_FAILED_FLEEING.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { holds, withCharms } from "./charm-helpers.ts";
import { charmedCaster } from "./charm-cast-helpers.ts";
import { movedBy, applyInputs } from "../src/training/inputs.ts";
import { barOf, errorText, serverError } from "../src/training/actionBar.ts";
import { parseGlobalStrings } from "../src/training/GlobalStrings.ts";
import { ClientArchives } from "../src/gateway/ClientArchives.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { eventsOf } from "../src/engine/stream.ts";

const DOMINATE_MIND = 71289, HAMMER_OF_JUSTICE = 10308, ROOTS = 53308, PSYCHIC_SCREAM = 10890;

/** The human Khaonan beside a charmed caster, his presses through the client's handling (applyInputs). */
function humanVictim(caster: string) {
  const c = charmedCaster(caster, "Khaonan", 3, { quiet: true });
  c.victim.ai.controlled = true;
  // The human holds no rotation (scenario.ts; casters.ts decideFor refuses a controlled unit with one, combo trainer T1).
  delete c.victim.ai.rotation;
  const press = (n: number) => {
    const from = c.world.events.length;
    applyInputs(c.world, c.victim, barOf("druid:healer"), [{ kind: "action", n }], [DOMINATE_MIND]);
    c.run(100);
    return eventsOf(c.world.events.slice(from), "castFailed").filter((e) => e.unit === c.victim.id);
  };
  return { ...c, press };
}

test("stunned: his mover is held, a press is refused with SPELL_FAILED_STUNNED", () => withCharms(() => {
  const c = humanVictim("Durgur");
  assert.equal(movedBy(c.victim, [DOMINATE_MIND]), null);
  castTriggered(c.world, c.me, c.victim, HAMMER_OF_JUSTICE, c.world.time);
  assert.ok(holds(c.victim, HAMMER_OF_JUSTICE));
  assert.equal(movedBy(c.victim, [DOMINATE_MIND]), "held");
  const failed = c.press(1);
  assert.ok(failed.length > 0, "the press went out and was refused");
  assert.equal(serverError(failed[0]!.reason, failed[0]!.spell, failed[0]!.result), "SPELL_FAILED_STUNNED");
}));

test("rooted: his mover is held, his casts go on", () => withCharms(() => {
  const c = humanVictim("Durgur");
  // Entangling Roots: the triggered hit from the charmed paladin stands for a charmed druid's cast (the aura is the same).
  castTriggered(c.world, c.me, c.victim, ROOTS, c.world.time);
  assert.ok(holds(c.victim, ROOTS));
  assert.equal(movedBy(c.victim, [DOMINATE_MIND]), "held");
  assert.deepEqual(c.press(1).map((e) => e.result), [], "no refusal of his own under a root");
}));

test("feared: the server moves him, a press is refused with SPELL_FAILED_FLEEING", () => withCharms(() => {
  const c = humanVictim("Stalorent");
  castTriggered(c.world, c.me, c.victim, PSYCHIC_SCREAM, c.world.time);
  assert.ok(holds(c.victim, PSYCHIC_SCREAM));
  assert.equal(movedBy(c.victim, [DOMINATE_MIND]), "flee");
  const failed = c.press(1);
  assert.ok(failed.length > 0);
  assert.equal(serverError(failed[0]!.reason, failed[0]!.spell, failed[0]!.result), "SPELL_FAILED_FLEEING");
}));

test("charmed himself: every input dropped (\"charm\")", () => withCharms(() => {
  const c = humanVictim("Durgur");
  c.victim.auras.push({ spell: DOMINATE_MIND, until: c.world.time + 12_000, source: c.boss.id });
  assert.equal(movedBy(c.victim, [DOMINATE_MIND]), "charm");
}));

const CLIENT_DIR = process.env["CLIENT_DIR"] ?? "F:/Wow/wow_second";
test("the texts: SPELL_FAILED_STUNNED and SPELL_FAILED_FLEEING in GlobalStrings.lua in both locales (read 7 Dec 2026)", { skip: existsSync(`${CLIENT_DIR}/Data`) ? false : `no client at ${CLIENT_DIR}` }, async () => {
  for (const locale of ["enGB", "deDE"] as const) {
    const chain = await ClientArchives.open(CLIENT_DIR, locale);
    try {
      const strings = parseGlobalStrings(new TextDecoder().decode(chain.read("Interface/FrameXML/GlobalStrings.lua")));
      for (const key of ["SPELL_FAILED_STUNNED", "SPELL_FAILED_FLEEING"]) assert.ok(errorText(strings, key).length > 0, `${locale} ${key}`);
    } finally { chain.close(); }
  }
});
