// S7c1 Task 6: the Discipline Priest's rotation (server/rotations/disc-priest.json, Wowhead's guide) as a test rotation: it loads, enables
// Stalorent, and her decisions in the fights and over hand-built views follow its entries. ROTATIONS had no priest:healer rotation until
// Task 13, so it is passed through buildScenario's `rotations` option (the same file since).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decide, loadRotation, type EntryTarget, type ResolvedEntry, type Rotation } from "../src/engine/rotation.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { KITS, ROTATION_SPELLS } from "../src/engine/character/specs.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, step } from "../src/engine/world.ts";
import { addAura, removeAura } from "../src/engine/combat.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf, type StreamEvent } from "../src/engine/stream.ts";
import { casterDecider, setAim } from "../src/engine/casters.ts";
import { boss } from "../src/engine/director.ts";
import type { CasterView } from "../src/engine/spells/view.ts";
import type { CastRefusal } from "../src/engine/spells/castable.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";
import { priestLab } from "./priest-helpers.ts";

const RAW = JSON.parse(readFileSync("tests/golden/server/rotations/disc-priest.json", "utf8")) as Rotation;
const rotation = loadRotation(RAW);
const rotations = { ...ROTATIONS, "priest:healer": rotation };
/** Life Tap rank 8 (the warlock's runner). */
const LIFE_TAP = 57946;
const PWS = 48066, PENANCE = 53007, POM = 48113, FLASH = 48071, BINDING = 48120, GREATER = 48063, RENEW = 48068, POH = 48072,
  DESPERATE = 48173, HYMN = 64843, PS = 33206, PI = 10060, IF = 14751, HOPE = 64901, DISPEL = 988, ABOLISH = 552, INNER_FIRE = 48168,
  WEAKENED_SOUL = 6788, RAPTURE = 47537, FROST_FEVER = 67767;

test("it loads: every name a kit spell or an aura, the source Wowhead's guide (2023-11-11, read 2026-12-06), notes in both locales", () => {
  const names = ROTATION_SPELLS["priest:healer"]!, kit = KITS["priest:healer"]!;
  for (const id of Object.values(names)) assert.ok(kit.includes(id) || [WEAKENED_SOUL, RAPTURE, 59891].includes(id), String(id));
  assert.deepEqual(kit.filter((id) => !Object.values(names).includes(id)), [], "every kit spell has a name");
  const source = RAW.source as { site: string; updated: string; read: string };
  assert.deepEqual([source.site, source.updated, source.read], ["Wowhead", "2023-11-11", "2026-12-06"]);
  assert.ok(RAW.notes!.enGB && RAW.notes!.deDE);
  for (const e of RAW.entries) assert.ok(e.notes?.enGB && e.notes.deDE, e.id);
  assert.deepEqual(rotation.entries.filter((e) => e.off).map((e) => e.id), ["renew", "greater-heal", "power-infusion"]);
  assert.deepEqual(rotation.cureTypes, [1, 3]);
  assert.ok(rotation.profiled);
  // The notes name no game text as plain words: Heroism and Shadowfiend come from Spell.dbc too.
  assert.ok(!/Heroism|Heldentum|Shadowfiend|Schattengeist/.test(JSON.stringify(RAW)));
});

/** A fight with the disc rotation passed; its playbook read from the file and changeable in memory. */
function fight(bossId: string, difficulty: World["difficulty"] = "10n", seed = 1, edit?: (b: Playbook) => void) {
  const playbook = JSON.parse(readFileSync(`server/playbooks/${bossId}.json`, "utf8")) as Playbook;
  edit?.(playbook);
  const { world, systems } = buildScenario({ profile: "azerothcore", seed, start: "pull", difficulty, playbook, rotations });
  const st = inWorld(world).find((u) => u.name === "Stalorent")!;
  return { world, systems, st };
}

/** Steps `ms` and returns her decisions with a spell, each with the units' state before its step (hp, max, the shield's blockers). */
function decisions(world: World, systems: Parameters<typeof step>[1], st: Unit, ms: number) {
  /** The latest end of a Weakened Soul (`soulUntil`) and of a shield (`shieldUntil`) it held, from anyone (0 for none). */
  type Before = { hp: number; maxHp: number; soulUntil: number; shieldUntil: number };
  const out: { entry: string; spell: number; target: number; at: number; before: Map<number, Before>; damagedBy: Set<number> }[] = [];
  const end = world.time + ms;
  while (world.time < end) {
    const before = new Map<number, Before>(world.units.map((u) => [u.id, {
      hp: u.hp, maxHp: u.maxHp, soulUntil: Math.max(0, ...u.auras.filter((a) => a.spell === WEAKENED_SOUL).map((a) => a.until)),
      shieldUntil: Math.max(0, ...u.auras.filter((a) => a.spell === PWS).map((a) => a.until)),
    }]));
    const from = world.events.length;
    step(world, systems);
    const events = world.events.slice(from);
    for (const d of eventsOf(events, "decision")) {
      if (d.unit !== st.id || d.spell === undefined) continue;
      // Hurt in the step: a damage event, or a warlock's Life Tap 57946, whose health cost writes no damage event (17 Dec 2026: Stellena
      // tapped, then the shield's Glyph of Power Word: Shield heal topped her up in the same step).
      const damagedBy = new Set([...eventsOf(events, "damage").filter((e) => e.t <= d.t && e.amount > 0).map((e) => e.unit),
        ...eventsOf(events, "spell").filter((e) => e.t <= d.t && e.spell === LIFE_TAP).map((e) => e.unit)]);
      out.push({ entry: d.entry!, spell: d.spell, target: d.target!, at: d.at, before, damagedBy });
    }
  }
  return out;
}

test("Stalorent is enabled with it (buildScenario rotations option, and ROTATIONS since S7c1 Task 13): casterState set, no model heal from her in 60 s", () => {
  const { world, systems, st } = fight("marrowgar");
  assert.ok(casterState(st), "on the runner");
  assert.ok(st.ai.rotation);
  const without = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) });
  const fromRotations = inWorld(without.world).find((u) => u.name === "Stalorent")!;
  assert.ok(casterState(fromRotations) && (fromRotations.ai.rotation as { spec: string }).spec === "priest:healer", "ROTATIONS holds disc-priest.json since Task 13");
  const from = world.events.length;
  for (let t = 0; t < 60_000; t += world.step) step(world, systems);
  const heals = eventsOf(world.events.slice(from), "heal").filter((e) => e.source === st.id);
  assert.ok(heals.length > 0, "she heals");
  assert.ok(heals.every((e) => e.spell !== 0), "no model heal (spell 0) from her");
});

test("Marrowgar 10n, seed 1, 120 s: her decisions follow the entries' targets and conditions", () => {
  const { world, systems, st } = fight("marrowgar");
  const ds = decisions(world, systems, st, 120_000);
  assert.ok(ds.length >= 20, `${ds.length} casts`);
  const unit = (id: number) => world.units[id]!;
  const hurt = (d: (typeof ds)[number], id: number) => { const b = d.before.get(id)!; return b.hp < b.maxHp || d.damagedBy.has(id); };
  // pw-shield-raid: never a tank, never a member at full health, never one holding Weakened Soul or a shield (anyone's).
  const raid = ds.filter((d) => d.entry === "pw-shield-raid");
  assert.ok(raid.length > 0, "she shields the raid");
  for (const d of raid) {
    assert.notEqual(unit(d.target).role, "tank", `${unit(d.target).name} is a tank`);
    assert.ok(hurt(d, d.target), `${unit(d.target).name} was hurt`);
    // A blocker ending at or before the decision's ms is gone by then (expireAuras); a shield may also break in the decision's step.
    const b = d.before.get(d.target)!;
    assert.ok(b.soulUntil <= d.at, `${unit(d.target).name} held Weakened Soul until ${b.soulUntil} at ${d.at}`);
    assert.ok(b.shieldUntil <= d.at || d.damagedBy.has(d.target), `${unit(d.target).name} held a shield until ${b.shieldUntil} at ${d.at}`);
  }
  // pw-shield-tank at the main tank (its cooldown condition: the next test).
  const tank = ds.filter((d) => d.entry === "pw-shield-tank");
  assert.ok(tank.length > 0, "a shield at the tank during Rapture's cooldown");
  for (const d of tank) assert.equal(d.target, world.run!.mainTank);
  // Prayer of Mending at the main tank; Penance at a member below 85 % (or hurt during its step).
  const poms = ds.filter((d) => d.entry === "prayer-of-mending");
  assert.ok(poms.length > 0 && poms.every((d) => d.target === world.run!.mainTank));
  const penances = ds.filter((d) => d.entry === "penance");
  assert.ok(penances.length > 0);
  for (const d of penances) { const b = d.before.get(d.target)!; assert.ok(b.hp * 100 < 85 * b.maxHp || d.damagedBy.has(d.target), `${unit(d.target).name}`); }
  // Off: Renew, Greater Heal and Power Infusion are never chosen.
  assert.ok(!ds.some((d) => [RENEW, GREATER, PI].includes(d.spell)));
});

test("pw-shield-tank is chosen only while casterState(Stalorent).cooldowns[47537] is beyond the decision's ms", () => {
  const { world, systems, st } = fight("marrowgar");
  let seen = 0;
  for (let t = 0; t < 120_000; t += world.step) {
    const from = world.events.length;
    step(world, systems);
    for (const d of eventsOf(world.events.slice(from), "decision")) {
      if (d.unit !== st.id || d.entry !== "pw-shield-tank") continue;
      seen++;
      assert.ok((casterState(st)!.cooldowns[RAPTURE] ?? 0) > d.at, `at ${d.at}: Rapture's cooldown ${casterState(st)!.cooldowns[RAPTURE]}`);
    }
  }
  assert.ok(seen > 0, "at least one");
});

// Hand-built views (the order and the profiles): each entry target's view, the caster's part shared.
const ME = 3, MT = 1, PICK = 7, SHIELD = 8, CURE = 9;
const free = (): Record<number, CastRefusal | null> => Object.fromEntries(rotation.spells.map((s) => [s, null]));
function view(target: number | null, over: Partial<CasterView> = {}): CasterView {
  return { at: 0, unit: ME, target, targetHp: 100, hp: 100, buffs: [{ spell: INNER_FIRE, remains: 1_000_000, stacks: 1 }], debuffs: [], pending: [], cooldowns: {}, gcd: {}, mana: 30000,
    maxMana: 30000, moving: false, runes: null, runicPower: 0, maxRunicPower: 0, casting: null, missiles: [], queued: [], castable: free(), attacking: null,
    nextMelee: null, lastGcd: null, targetInMelee: false, poolHp: [], groupHp: [], ...over };
}
type Over = { heal?: Partial<CasterView>; mt?: Partial<CasterView>; self?: Partial<CasterView>; shield?: Partial<CasterView>; cure?: Partial<CasterView>; all?: Partial<CasterView> };
/** Nobody to cure or to shield unless `cure` or `shield` is given (their spells are refused for their target). */
function views(o: Over = {}) {
  const asked: string[] = [];
  const of = (kind: EntryTarget, entry?: ResolvedEntry): CasterView => {
    asked.push(entry?.id ?? kind);
    const refusedFor = (spells: number[]) => ({ castable: { ...(o.all?.castable ?? free()), ...Object.fromEntries(spells.map((s) => [s, "target" as const])) } });
    return kind === "heal" ? view(PICK, { targetHp: 90, ...o.all, ...o.heal })
      : kind === "mainTank" ? view(MT, { targetHp: 90, ...o.all, ...o.mt })
        : kind === "shield" ? (o.shield ? view(SHIELD, { ...o.all, ...o.shield }) : view(null, { ...o.all, ...refusedFor([PWS]) }))
          : kind === "cure" ? (o.cure ? view(CURE, { ...o.all, ...o.cure }) : view(null, { ...o.all, ...refusedFor([DISPEL, ABOLISH]) }))
            : view(ME, { targetHp: 100, ...o.all, ...o.self });
  };
  return Object.assign(of, { asked });
}
const cd = (ids: number[], why: CastRefusal = "cooldown") => ({ castable: { ...free(), ...Object.fromEntries(ids.map((id) => [id, why])) } });

test("decide over built views: below 25 % the order is pain suppression, (desperate prayer on herself), shield, penance, binding/flash", () => {
  const low = { heal: { targetHp: 20 } };
  assert.deepEqual(decide(views(low), rotation, "raid").intent, { spell: PS, target: PICK });
  assert.deepEqual(decide(views({ ...low, all: { ...cd([PS]), hp: 20 } }), rotation, "raid").intent, { spell: DESPERATE, target: ME });
  assert.deepEqual(decide(views({ ...low, all: cd([PS]) }), rotation, "raid").intent, { spell: PWS, target: PICK });
  // Her own Weakened Soul on the pick: no shield; Penance.
  const ws = { heal: { targetHp: 20, debuffs: [{ spell: WEAKENED_SOUL, remains: 10000, stacks: 1 }] } };
  assert.deepEqual(decide(views({ ...ws, all: cd([PS]) }), rotation, "raid").intent, { spell: PENANCE, target: PICK });
  assert.deepEqual(decide(views({ ...ws, all: { ...cd([PS, PENANCE]), hp: 80 } }), rotation, "raid").intent, { spell: BINDING, target: PICK });
  assert.deepEqual(decide(views({ ...ws, all: cd([PS, PENANCE]) }), rotation, "raid").intent, { spell: FLASH, target: PICK });
  // The emergency entries hold for the tank profile too (no profile).
  assert.deepEqual(decide(views({ ...ws, all: cd([PS, PENANCE]) }), rotation, "tank").intent, { spell: FLASH, target: PICK });
});

// S7c1b [Fable, 7 Dec 2026]: the raid profile's 65 % Binding Heal and Flash Heal only while her mana is above 60 % (mod-playerbots'
// HealerAutoSaveManaMultiplier, ConserveManaStrategy.cpp l.92–127: a whole percent above 60, so at least 61 %); at or below it the 45 % entries.
test("the save-mana gate: at 61 % mana the 65 % entries, at 60.99 % only the 45 % entries; the 25 % tier holds at any mana", () => {
  const busy = cd([PS, PENANCE, POM]);
  const ws = [{ spell: WEAKENED_SOUL, remains: 10000, stacks: 1 }];
  const at = (mana: number, targetHp: number, hp = 100) => decide(views({ all: { ...busy, mana, hp }, heal: { targetHp, debuffs: ws } }), rotation, "raid");
  // 61 %: the pick at 60 % gets Flash Heal from the 65 % entry, Binding Heal when she is hurt too.
  assert.deepEqual([at(18300, 60).entry, at(18300, 60).intent], ["flash-heal", { spell: FLASH, target: PICK }]);
  assert.deepEqual([at(18300, 60, 80).entry, at(18300, 60, 80).intent], ["binding-heal", { spell: BINDING, target: PICK }]);
  // 60.99 %: the pick at 60 % waits (the gate fails, then the 45 % entries' health); at 40 % the save-mana entries answer.
  const gated = at(18297, 60);
  assert.equal(gated.intent, null);
  assert.deepEqual(gated.above.find((a) => a.entry === "flash-heal"), { entry: "flash-heal", cond: 1, value: (18297 / 30000) * 100 });
  assert.deepEqual(gated.above.find((a) => a.entry === "flash-heal-save-mana"), { entry: "flash-heal-save-mana", cond: 0, value: 60 });
  assert.deepEqual([at(18297, 40).entry, at(18297, 40).intent], ["flash-heal-save-mana", { spell: FLASH, target: PICK }]);
  assert.deepEqual([at(18297, 40, 80).entry, at(18297, 40, 80).intent], ["binding-heal-save-mana", { spell: BINDING, target: PICK }]);
  // The 25 % tier is not gated: at 10 % mana the pick at 20 % still gets the critical Flash Heal.
  assert.deepEqual([at(3000, 20).entry, at(3000, 20).intent], ["flash-heal-critical", { spell: FLASH, target: PICK }]);
  // The tank profile has no gate: its Flash Heal below 85 % at 10 % mana.
  assert.deepEqual(decide(views({ all: { ...busy, mana: 3000 }, heal: { targetHp: 80 }, mt: { debuffs: ws } }), rotation, "tank").intent, { spell: FLASH, target: PICK });
});

test("inner-focus only with Divine Hymn ready and 5 pool members at or below 65 %; then divine-hymn while Inner Focus is up", () => {
  const four = { poolHp: [60, 60, 60, 60, 90] }, five = { poolHp: [60, 60, 60, 60, 65] };
  const busy = cd([POM, PENANCE]);
  assert.notEqual(decide(views({ all: { ...busy, ...four } }), rotation, "raid").intent?.spell, IF);
  assert.deepEqual(decide(views({ all: { ...busy, ...five } }), rotation, "raid").intent, { spell: IF, target: ME });
  assert.notEqual(decide(views({ all: { ...busy, ...five, cooldowns: { [HYMN]: 1000 } } }), rotation, "raid").intent?.spell, IF);
  const focused = { buffs: [{ spell: INNER_FIRE, remains: 1_000_000, stacks: 1 }, { spell: IF, remains: null, stacks: 1 }] };
  assert.deepEqual(decide(views({ all: { ...busy, ...five, ...focused, ...cd([POM, PENANCE, IF]) } }), rotation, "raid").intent, { spell: HYMN, target: ME });
});

test("inner-fire when it is gone: remove her 48168 in the lab, the next decision casts it at herself", () => {
  const l = priestLab(casterDecider, { enable: true, keep: [INNER_FIRE] });
  l.priest.ai.rotation = structuredClone(rotation);
  setAim(l.priest, { heal: true });
  // Nobody hurt: nothing else to do.
  l.tank.hp = l.tank.maxHp; l.model.hp = l.model.maxHp;
  removeAura(l.world, l.priest, INNER_FIRE);
  let first: { entry: string | null; spell?: number; target?: number } | undefined;
  for (let i = 0; i < 40 && !first; i++) {
    l.tank.hp = l.tank.maxHp;
    const from = l.world.events.length;
    step(l.world, l.systems);
    first = eventsOf(l.world.events.slice(from), "decision").find((d) => d.unit === l.priest.id && d.spell !== undefined);
  }
  assert.ok(first, "a decision");
  assert.equal(first.entry, "inner-fire");
  assert.deepEqual([first.spell, first.target], [INNER_FIRE, l.priest.id]);
});

test("off: renew, greater-heal, power-infusion; the tank profile (a pool of tanks) uses only its entries and the shared ones", () => {
  const tankOnly = rotation.entries.filter((e) => e.profile === "tank").map((e) => e.id);
  const raidOnly = rotation.entries.filter((e) => e.profile === "raid").map((e) => e.id);
  assert.deepEqual(tankOnly, ["pw-shield-main-tank", "binding-heal-tank", "flash-heal-tank"]);
  assert.deepEqual(raidOnly, ["pw-shield-raid", "pw-shield-tank", "prayer-of-healing", "binding-heal", "flash-heal", "binding-heal-save-mana", "flash-heal-save-mana"]);
  // Everything holds and nothing is castable: the trace walks every entry of the profile.
  const nothing = { all: cd(rotation.spells, "power"), heal: { targetHp: 20 }, shield: {}, cure: {} };
  for (const [profile, other] of [["tank", raidOnly], ["raid", tankOnly]] as const) {
    const v = views(nothing);
    const d = decide(v, rotation, profile);
    assert.equal(d.intent, null);
    assert.ok(!d.above.some((a) => other.includes(a.entry)), `${profile}: no entry of the other profile`);
    for (const id of ["renew", "greater-heal", "power-infusion"]) assert.deepEqual(d.above.find((a) => a.entry === id), { entry: id, off: true });
  }
  // The tank profile: the shield at the main tank without Weakened Soul.
  assert.deepEqual(decide(views({ all: cd([POM, PENANCE]) }), rotation, "tank").intent, { spell: PWS, target: MT });
});

test("cures: a disease (Frost Fever 67767 on Teresa, Deathwhisper 10n) → abolish-disease; dispel-magic waits (no magic aura)", () => {
  const { world, systems, st } = fight("deathwhisper");
  while (world.combatStart === null) step(world, systems);
  const teresa = inWorld(world).find((u) => u.name === "Teresa")!;
  addAura(world, teresa, FROST_FEVER, 15000, boss(world)!);
  let first: Extract<StreamEvent, { e: "decision" }> | undefined;
  for (let i = 0; i < 100 && !first; i++) {
    const from = world.events.length;
    step(world, systems);
    first = eventsOf(world.events.slice(from), "decision").find((d) => d.unit === st.id && d.spell !== undefined);
  }
  assert.ok(first, "a decision");
  assert.equal(first.entry, "abolish-disease");
  assert.deepEqual([first.spell, first.target], [ABOLISH, teresa.id]);
  assert.deepEqual(first.above.find((a) => a.entry === "dispel-magic"), { entry: "dispel-magic", refused: "target" });
});

void [POH, HOPE];

// S7c1 Task 10: the mana test's measure for Stalorent (tools/healer-mana.ts): her cheapest rotation spell without a precondition, in the
// priest lab with her whole premade sheet. The plan named Renew (Mental Agility −10 %: 17 % of 3863 → 590); her Flash Heal is cheaper:
// 18 % → 695, −15 % Improved Flash Heal 63506 and −10 % Glyph of Flash Heal 55679 → 521 (tests/engine-pri-mana.test.ts, S7a1).
test("the mana measure: Stalorent's cheapest of Flash Heal, Binding Heal, Renew and Prayer of Healing is Flash Heal (521), and her margin", async () => {
  const { cheapestHeal, MANA_UNITS } = await import("../tools/healer-mana.ts");
  const { priest } = priestLab(() => null, { full: true });
  const of = MANA_UNITS["Stalorent"]!.cheapest;
  assert.deepEqual([...of], [FLASH, BINDING, RENEW, POH]);
  const c = cheapestHeal(priest, of);
  assert.equal(c.spell, FLASH);
  assert.equal(c.cost, 521);
  const costs = of.map((id) => cheapestHeal(priest, [id]).cost);
  assert.equal(c.cost, Math.min(...costs));
  assert.ok(costs.filter((x) => x === c.cost).length === 1, `one lowest: ${costs.join(", ")}`);
  assert.ok(c.cost > 0);
  assert.equal(c.margin, (priest.power ?? 0) - c.cost);
});
