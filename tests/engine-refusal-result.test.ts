// S7c2 Task 2: the SpellCastResult behind a refusal word that stands for several, named by the check that refused (castable.ts
// RefusalDetail; hooks.ts ScriptRefusal): Weakened Soul's TARGET_AURASTATE (SI l.1860–1861) beside PW:S's AURA_BOUNCED (PRI l.744–760),
// Penance's UNIT_NOT_INFRONT (PRI l.645) beside BAD_TARGETS, Divine Protection's CASTER_AURASTATE (S l.6005–6006).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { planCast, type RefusalDetail } from "../src/engine/spells/castable.ts";
import { serverCastRequest } from "../src/engine/spells/spellQueue.ts";
import { recordOf } from "../src/engine/spells/data.ts";
import { serverError } from "../src/training/actionBar.ts";
import { priestLab, heldOf } from "./priest-helpers.ts";
import { palLab } from "./paladin-helpers.ts";

const PW_SHIELD = 48066, WEAKENED_SOUL = 6788, PENANCE = 53007, DIVINE_PROTECTION = 498, IMMUNE_SHIELD_MARKER = 61988;

test("PW:S at a Weakened Soul holder: 'aura', TARGET_AURASTATE (CheckTarget's ExcludeTargetAuraSpell, SI l.1860–1861)", () => {
  const { world, priest, model } = priestLab(() => null, { enable: true });
  model.auras.push({ spell: WEAKENED_SOUL, until: world.time + 15000, source: priest.id });
  const detail: RefusalDetail = {};
  assert.equal(planCast(world, priest, { spell: PW_SHIELD, target: model.id }, world.time, detail), "aura");
  assert.equal(detail.result, "SPELL_FAILED_TARGET_AURASTATE");
});

test("PW:S at a holder of a stronger PW:S: 'aura', the script's declared AURA_BOUNCED named at its check (PRI l.757)", () => {
  const { world, priest, model, systems } = priestLab((_w, _u, at) => (at === 0 ? { spell: PW_SHIELD, target: model.id } : null), { enable: true });
  run(world, 100, systems);
  const held = heldOf(model, PW_SHIELD, priest)!;
  held.amounts = { 0: 99999 };
  model.auras = model.auras.filter((a) => a.spell !== WEAKENED_SOUL);
  const detail: RefusalDetail = {};
  assert.equal(planCast(world, priest, { spell: PW_SHIELD, target: model.id }, world.time + 2000, detail), "aura");
  assert.equal(detail.result, "SPELL_FAILED_AURA_BOUNCED");
  assert.equal(serverError("aura", PW_SHIELD, detail.result), "SPELL_FAILED_AURA_BOUNCED");
});

test("a script's plain refusal with a declared result names it too: Divine Protection under Forbearance is TARGET_AURASTATE (PAL l.2060–2076)", () => {
  const { world, pal } = palLab(() => null, { enable: true });
  pal.auras.push({ spell: 25771, until: world.time + 120000, source: pal.id });
  const detail: RefusalDetail = {};
  assert.equal(planCast(world, pal, { spell: DIVINE_PROTECTION, target: pal.id }, world.time, detail), "aura");
  assert.equal(detail.result, "SPELL_FAILED_TARGET_AURASTATE");
});

test("Penance at the dummy behind her: 'target', UNIT_NOT_INFRONT (spell_pri_penance CheckCast, PRI l.645); in front it plans", () => {
  const { world, priest, dummy } = priestLab(() => null, { enable: true });
  priest.facing = Math.PI; // the dummy stands at x 13, she at 0: now behind her
  const detail: RefusalDetail = {};
  assert.equal(planCast(world, priest, { spell: PENANCE, target: dummy.id }, world.time, detail), "target");
  assert.equal(detail.result, "SPELL_FAILED_UNIT_NOT_INFRONT");
  priest.facing = 0;
  assert.equal(typeof planCast(world, priest, { spell: PENANCE, target: dummy.id }, world.time, {}), "object");
});

test("Divine Protection under 61988: 'aura', CASTER_AURASTATE (S l.6005–6006), not its script's TARGET_AURASTATE", () => {
  const { world, pal } = palLab(() => null, { enable: true });
  assert.equal(recordOf(DIVINE_PROTECTION)!.cast!.excludeCasterAuraSpell, IMMUNE_SHIELD_MARKER);
  pal.auras.push({ spell: IMMUNE_SHIELD_MARKER, until: world.time + 30000, source: pal.id });
  const detail: RefusalDetail = {};
  assert.equal(planCast(world, pal, { spell: DIVINE_PROTECTION, target: pal.id }, world.time, detail), "aura");
  assert.equal(detail.result, "SPELL_FAILED_CASTER_AURASTATE");
});

test("without a detail the words are the same (the bots' path): planCast's return does not change", () => {
  const { world, priest, model } = priestLab(() => null, { enable: true });
  model.auras.push({ spell: WEAKENED_SOUL, until: world.time + 15000, source: priest.id });
  assert.equal(planCast(world, priest, { spell: PW_SHIELD, target: model.id }, world.time), "aura");
});

test("the client's request path puts the result on castFailed (SMSG_CAST_FAILED carries the SpellCastResult, S l.4831–4840)", () => {
  const { world, priest, model, systems } = priestLab(() => null, { enable: true });
  model.auras.push({ spell: WEAKENED_SOUL, until: world.time + 15000, source: priest.id });
  serverCastRequest(world, priest, { spell: PW_SHIELD, target: model.id }, world.time);
  run(world, 50, systems);
  const failed = eventsOf(world.events, "castFailed").filter((e) => e.unit === priest.id);
  assert.deepEqual(failed.map((e) => [e.spell, e.reason, e.result]), [[PW_SHIELD, "aura", "SPELL_FAILED_TARGET_AURASTATE"]]);
});

test("serverError prefers the named result; without one, a spell whose 'aura' can come from its record and its script throws", () => {
  assert.equal(serverError("aura", PW_SHIELD, "SPELL_FAILED_TARGET_AURASTATE"), "SPELL_FAILED_TARGET_AURASTATE");
  assert.equal(serverError("target", PENANCE, "SPELL_FAILED_UNIT_NOT_INFRONT"), "SPELL_FAILED_UNIT_NOT_INFRONT");
  assert.equal(serverError("target", PENANCE), "SPELL_FAILED_BAD_TARGETS");
  assert.throws(() => serverError("aura", PW_SHIELD), /cannot be told apart/);
  assert.throws(() => serverError("aura", DIVINE_PROTECTION), /cannot be told apart/);
  assert.equal(serverError("aura", DIVINE_PROTECTION, "SPELL_FAILED_CASTER_AURASTATE"), "SPELL_FAILED_CASTER_AURASTATE");
});
