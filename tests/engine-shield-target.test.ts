// S7c1 Task 2: the entry target `shield`, mod-playerbots' "power word: shield on not full" chooser
// (CastPowerWordShieldOnNotFullAction::GetTarget, PB Ai/Class/Priest/PriestActions.cpp l.83–107) inside the healer slot's pool, and the
// entry option `noTanks` (ours, the guide's "tanks avoided" [Fable, 6 Dec 2026, (b)]).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shieldTarget, SPELL_DISTANCE } from "../src/engine/healTarget.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld } from "../src/engine/world.ts";
import { addAura } from "../src/engine/combat.ts";
import { loadRotation, RotationError } from "../src/engine/rotation.ts";
import type { HealPoolMember, Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";

const WEAKENED_SOUL = 6788, PW_SHIELD = 48066;

/** The 10n Marrowgar raid at the pull (seed 1), every player at full health on Stalorent's spot; `place(name, yd, pct)` moves one along x and hurts it. */
function raid(pool?: HealPoolMember[]) {
  const book = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  if (pool) book.slots.find((s) => s.id === "healers")!.healPool = pool;
  const { world } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: book, casters: false });
  const players = inWorld(world).filter((u) => u.kind === "player");
  const by = (name: string): Unit => players.find((u) => u.name === name)!;
  const priest = by("Stalorent");
  for (const u of players) { u.pos = { ...priest.pos }; u.hp = u.maxHp; }
  const place = (name: string, yd: number, pct: number): Unit => {
    const u = by(name);
    u.pos = { x: priest.pos.x + yd + u.combatReach + priest.combatReach, y: priest.pos.y };
    u.hp = Math.round((u.maxHp * pct) / 100);
    return u;
  };
  return { world, priest, by, place };
}

test("the lowest health percent among the not-full members within 28.5 yd", () => {
  const { world, priest, place } = raid();
  const teresa = place("Teresa", 5, 50);
  place("Ocnan", 10, 60);
  assert.equal(shieldTarget(world, priest), teresa);
});

test("a member at full health, dead, or farther than 28.5 yd is skipped", () => {
  const { world, priest, by, place } = raid();
  assert.equal(shieldTarget(world, priest), null, "nobody hurt: nobody to shield (Unit::IsFullHealth)");
  const teresa = place("Teresa", 5, 20);
  teresa.alive = false;
  place("Stellena", SPELL_DISTANCE + 1, 10);
  const ocnan = place("Ocnan", SPELL_DISTANCE - 1, 99);
  assert.equal(shieldTarget(world, priest), ocnan);
  assert.ok(by("Ocnan").hp < by("Ocnan").maxHp);
});

test("a member holding Weakened Soul 6788 or Power Word: Shield 48066, from anyone, is skipped", () => {
  const { world, priest, by, place } = raid();
  const teresa = place("Teresa", 5, 20);
  const ocnan = place("Ocnan", 5, 30);
  const stellena = place("Stellena", 5, 40);
  // Another unit's auras (any caster, any rank: HasAnyAuraOf compares names, PB Bot/PlayerbotAI.cpp l.3384–3405).
  addAura(world, teresa, WEAKENED_SOUL, 15000, by("Khaonan"));
  addAura(world, ocnan, PW_SHIELD, 30000, by("Khaonan"));
  assert.equal(shieldTarget(world, priest), stellena);
});

test("a tie goes to the later member in raid order (MinValueCalculator >=, PB Bot/PlayerbotAI.h l.107–114)", () => {
  const { world, priest, place } = raid();
  const teresa = place("Teresa", 5, 50);
  const stellena = place("Stellena", 5, 50);
  // The same percent needs the same fraction: set both to exactly half of their own maximum.
  teresa.hp = teresa.maxHp / 2; stellena.hp = stellena.maxHp / 2;
  assert.equal(shieldTarget(world, priest), stellena);
});

test("noTanks leaves both tanks out, the off tank Durgur included; without it Valdris at 30 % wins", () => {
  const { world, priest, place } = raid();
  const valdris = place("Valdris", 5, 30);
  place("Durgur", 5, 35);
  const teresa = place("Teresa", 5, 60);
  assert.equal(shieldTarget(world, priest), valdris);
  assert.equal(shieldTarget(world, priest, { noTanks: true }), teresa);
});

test("only the slot's pool: a pool of group:2 never picks a group-1 member", () => {
  const { world, priest, by, place } = raid(["group:2"]);
  place("Valdris", 5, 10);
  place("Khaonan", 5, 10);
  const yegos = place("Yegos", 5, 80);
  assert.equal(by("Valdris").group, 1);
  assert.equal(yegos.group, 2);
  assert.equal(shieldTarget(world, priest), yegos);
});

test("the export names only 6788 and 48066 'Weakened Soul' / 'Power Word: Shield' (the names HasAnyAuraOf compares)", () => {
  const data = JSON.parse(readFileSync("src/generated/characters.json", "utf8")) as { spells: Record<string, { name?: string }> };
  const named = Object.entries(data.spells).filter(([, r]) => ["weakened soul", "power word: shield"].includes((r.name ?? "").toLowerCase())).map(([id]) => Number(id)).sort((a, b) => a - b);
  assert.deepEqual(named, [WEAKENED_SOUL, PW_SHIELD]);
});

test("loadRotation: target shield; noTanks only true; noTanks on any entry whose target is not shield is refused at load", () => {
  const source = { site: "s", title: "t", url: "u", read: "2026-12-07" };
  const rot = (entry: Record<string, unknown>) => ({ spec: "priest:healer", source, entries: [{ id: "a", cast: "powerWordShield", ...entry }] });
  const tables = { kits: { "priest:healer": [PW_SHIELD] }, names: { "priest:healer": { powerWordShield: PW_SHIELD } } };
  const load = (raw: unknown) => loadRotation(raw, tables);
  const r = load(rot({ target: "shield", noTanks: true }));
  assert.equal(r.entries[0]!.target, "shield");
  assert.equal(r.entries[0]!.noTanks, true);
  assert.deepEqual(r.spellsByTarget.shield, [PW_SHIELD]);
  assert.equal(load(rot({ target: "shield" })).entries[0]!.noTanks, undefined);
  assert.throws(() => load(rot({ target: "shield", noTanks: false })), (e: unknown) => e instanceof RotationError && e.problem.code === "shape");
  assert.throws(() => load(rot({ target: "heal", noTanks: true })), (e: unknown) => e instanceof RotationError && e.problem.code === "target" && e.problem.entry === 0);
  assert.throws(() => load(rot({ noTanks: true })), (e: unknown) => e instanceof RotationError && e.problem.code === "target");
});
