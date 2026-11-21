# Boss Module, Plan B1: Reflexes from the Module

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The bots and the director no longer know Marrowgar. Burning ground, the charge at a player, impaled players, spikes before the boss, the far-spike rule and the "no walk back during the storm" come from his boss module. All 36 reference runs stay identical.

**Architecture:**
- This is spec step 3 ([docs/superpowers/specs/2026-11-21-boss-module-design.md](../specs/2026-11-21-boss-module-design.md) §3, "Bot reflexes, rules, reactions"). It builds on plan A (commit 03831e2: `BossModule`, `bossOf`, `conditions.ts`).
- The module gains plain data and small functions. The engine keeps the generic part:
  - `zones` and `pursuits`: what the fight holds now;
  - `incapacitating`, `targets`, `mechanics`, `reactions`: data;
  - `holdBlocked`: a condition.
- Two of Marrowgar's words stay in the recorded orders until the format change in plan C, because changing them now would change every frame's hash: the `Why` kinds `"spike"` and `fire`.
- Plan B is split in three, each leaving working software: B1 (this), B2 (unit flags, height and flight; spec step 4), B3 (starts, room with floor, cap; step 5).

**Tech Stack:** TypeScript (strict, `exactOptionalPropertyTypes`, `noUnusedLocals`), `node --test`, `node tools/golden.ts`.

**Commits:** only with the owner's go-ahead (AGENTS.md); otherwise leave the changes in the working tree.

---

## File structure

| File | Change | Responsibility |
| --- | --- | --- |
| `src/engine/boss.ts` | modify | `Zone`, `Pursuit`, `TargetRule`, `MechanicDef`, `ReactionDef`; the module's new fields. |
| `src/engine/bosses/marrowgar/index.ts` | modify | His zones (Coldflame patches, 3 yd), pursuit (the storm charge), Impaled, spikes first, far-spike, Disengage, no hold during the storm. |
| `src/engine/bots.ts` | modify | Reads the module; `around` and `exit` take zones. |
| `src/engine/director.ts` | modify | Hold, zone leash and mechanic rules from the module; `charging` goes. |
| `src/engine/playbook.ts` | modify | `Mechanic.kind` is any module rule name. |
| `tests/engine-boss-modules.test.ts` | modify | Marrowgar's zones and pursuit; every playbook rule kind and reaction exists in its module. |
| `tests/engine-conditions.test.ts` | modify | Its test module gains the new fields. |
| `tests/engine-bots.test.ts` | modify | `around` and `exit` with zones. |

---

### Task 1: The module's reflex fields and Marrowgar's values

**Files:**
- Modify: `src/engine/boss.ts`
- Modify: `src/engine/bosses/marrowgar/index.ts`
- Modify: `tests/engine-conditions.test.ts:9-19` (the test module)
- Test: `tests/engine-boss-modules.test.ts`

- [ ] **Step 1: Write the tests**

Append to `tests/engine-boss-modules.test.ts` (move the new imports to the top, below the existing ones):

```ts
import { buildScenario } from "../src/engine/scenario.ts";
import { step } from "../src/engine/world.ts";
import { goldenPlaybook } from "../tools/golden.ts";
import type { Pursuit, Zone } from "../src/engine/boss.ts";

test("Marrowgar's zones are his burning Coldflame patches (3 yd), his pursuit the storm charge", () => {
  const { world, systems } = buildScenario({ seed: 7, start: "storm", difficulty: "10n", playbook: goldenPlaybook() });
  const module = bossOf("marrowgar");
  let zone: Zone | undefined, pursuit: Pursuit | undefined;
  while (world.time < 30000 && !(zone && pursuit)) {
    step(world, systems);
    zone ??= module.zones(world)[0];
    pursuit ??= module.pursuits(world)[0];
  }
  assert.ok(zone && pursuit, "a patch and a charge within 30 s");
  const patch = world.units[zone.id]!;
  assert.equal(patch.kind, "coldflame");
  assert.equal(patch.ai["patch"], true);
  assert.equal(zone.radius, 3);
  assert.equal(zone.spell, 69146);
  assert.equal(pursuit.source, 0);
  assert.equal(world.units[pursuit.target]!.kind, "player");
  assert.equal(pursuit.key, 0, "the first charge of the storm");
});

test("every rule kind and reaction a stored playbook names exists in its boss module", () => {
  const book = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  const module = bossOf(book.boss);
  const missing: string[] = [];
  for (const rule of book.mechanics ?? []) if (!module.mechanics[rule.kind]) missing.push(`rule ${rule.kind}`);
  for (const phase of book.phases)
    for (const place of Object.values(phase.places)) if (place.react && !module.reactions[place.react]) missing.push(`reaction ${place.react}`);
  assert.deepEqual(missing, []);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-boss-modules.test.ts`
Expected: FAIL, `module.zones is not a function` (and `Cannot read properties of undefined` for `module.mechanics`).

- [ ] **Step 3: The types and the module's fields**

In `src/engine/boss.ts`, change the types import to:

```ts
import type { Role, Unit, World } from "./types.ts";
```

and add after `TriggerDef`:

```ts
/** Burning ground now: a circle a bot steps out of ("avoid aoe") and walks around. */
export interface Zone {
  /** The unit (or object) that burns, for a stable identity. */
  id: number;
  pos: Vec;
  /** Its facing: the side a bot steps to when it stands exactly in the middle. */
  facing: number;
  /** Where it hurts (yd from the middle). */
  radius: number;
  /** The spell that hurts there (the views draw its area kit). */
  spell: number;
}

/** A unit running at another (a charge, a hunting add); `key` changes with each new pursuit. */
export interface Pursuit {
  key: number;
  source: number;
  target: number;
}

/** The bodies' default kill order before the boss: the nearest living unit of this kind in reach, for these roles. */
export interface TargetRule {
  unit: string;
  roles: readonly Role[];
}

/** A playbook rule kind as an engine rule. `reach`: into reach of the nearest such unit out of reach from the stage spot. */
export interface MechanicDef {
  rule: "reach";
  unit: string;
}

/** A reaction a placement can name: the capability the engine runs when a pursuit aims at the bot. */
export interface ReactionDef {
  capability: "disengage";
  on: "pursuit";
}
```

In `interface BossModule`, after `triggers`, add:

```ts
  /** Burning ground now. */
  zones(world: World): Zone[];
  /** Who is being run at now. */
  pursuits(world: World): Pursuit[];
  /** Auras whose holder cannot act (its bot does nothing). */
  incapacitating: readonly number[];
  /** The bodies' default kill order before the boss. */
  targets: readonly TargetRule[];
  /** The playbook's rule kinds this boss offers, by name. */
  mechanics: Readonly<Record<string, MechanicDef>>;
  /** The reactions a placement may name, by name. */
  reactions: Readonly<Record<string, ReactionDef>>;
  /** While this holds, a tank does not walk him back to his spot (a placement's holdBoss). */
  holdBlocked?: Condition;
```

- [ ] **Step 4: Marrowgar's values**

In `src/engine/bosses/marrowgar/index.ts`, change the imports to:

```ts
import type { BossModule } from "../../boss.ts";
import { inWorld } from "../../world.ts";
import { EVENT_WARN_BONE_STORM, MARROWGAR, chargeTarget, engage, marrowgarAI, marrowgarHazards, spawnMarrowgar, stormCharges } from "./script.ts";
```

add to the header comment:

```ts
// The reflexes: his Coldflame patches burn 3 yd (script.ts, 69146 corrected from 5); the storm's charge
// runs at one player (BoneStormMoveTargetSelector, MovementInform counts the charges); Impaled holds
// its victim; the bodies hit spikes before him (mod-playerbots' "icc spike"); the playbook's far-spike
// rule; no walk back to his spot during the storm (he is passive, l.197).
```

and add to the `marrowgar` object, after `triggers`:

```ts
  zones: (world) => inWorld(world)
    .filter((u) => u.kind === "coldflame" && u.alive && u.ai["patch"])
    .map((u) => ({ id: u.id, pos: u.pos, facing: u.facing, radius: 3, spell: MARROWGAR.spells.coldflameDamage })),
  pursuits: (world) => {
    const boss = inWorld(world).find((u) => u.kind === "boss");
    const target = boss ? chargeTarget(boss) : null;
    return boss && target !== null ? [{ key: stormCharges(boss), source: boss.id, target }] : [];
  },
  incapacitating: [MARROWGAR.spells.impaled],
  targets: [{ unit: "spike", roles: ["healer", "melee", "ranged", "hunter"] }],
  mechanics: { "far-spike": { rule: "reach", unit: "spike" } },
  reactions: { disengage: { capability: "disengage", on: "pursuit" } },
  holdBlocked: { aura: "boneStorm" },
```

- [ ] **Step 5: The condition test's module**

In `tests/engine-conditions.test.ts`, in the `module` object, after `triggers: [...]`, add:

```ts
  zones: () => [],
  pursuits: () => [],
  incapacitating: [],
  targets: [],
  mechanics: {},
  reactions: {},
```

- [ ] **Step 6: Run the tests and the type check**

Run: `npx tsc --noEmit -p .`
Expected: no output.

Run: `node --test tests/engine-boss-modules.test.ts tests/engine-conditions.test.ts`
Expected: PASS, 11 tests.

Run: `node tools/golden.ts`
Expected: `all 36 runs identical` (nothing reads the new fields yet).

- [ ] **Step 7: Commit (with the owner's go-ahead)**

```powershell
git add src/engine/boss.ts src/engine/bosses/marrowgar/index.ts tests/engine-boss-modules.test.ts tests/engine-conditions.test.ts
git commit -m "Boss module: zones, pursuits, incapacitating auras, targets, mechanic rules, reactions"
```

---

### Task 2: The bots read the module

**Files:**
- Modify: `src/engine/bots.ts` (whole file below)
- Modify: `tests/engine-bots.test.ts:1-31`

- [ ] **Step 1: The helper tests take zones**

In `tests/engine-bots.test.ts`, replace the import of `Unit` and the `patch` helper:

```ts
import type { Unit } from "../src/engine/types.ts";
```

```ts
const patch = (x: number, y: number) => ({ pos: { x, y }, facing: 0 }) as Unit;
```

with:

```ts
import type { Zone } from "../src/engine/boss.ts";
```

```ts
/** A Coldflame patch as a zone: 3 yd, as Marrowgar's module has it. */
const patch = (x: number, y: number): Zone => ({ id: 0, pos: { x, y }, facing: 0, radius: 3, spell: 69146 });
```

Run: `npx tsc --noEmit -p .`
Expected: errors in `tests/engine-bots.test.ts`: a `Zone` is not assignable to a parameter of type `Unit` (`around` and `exit` still take units).

- [ ] **Step 2: Write the new `src/engine/bots.ts`**

```ts
// The bots' bodies: they walk to the director's order, step out of burning ground, react to a unit
// running at them, and fight through output models (damage, healing and threat per second). The models
// stand in for mod-playerbots' rotations; their figures are [I] until calibrated against AzerothCore
// runs and Rising Gods logs (docs/TRAINING-DESIGN.md §8, decision 10). What the fight holds (its
// burning ground, its pursuits, who cannot act, what to hit before the boss, the reactions a placement
// may name) comes from the boss module (src/engine/boss.ts).

import type { Unit, World } from "./types.ts";
import type { Zone } from "./boss.ts";
import { addThreat, dealDamage, hasAura, heal } from "./combat.ts";
import { MODELS, inReach } from "./models.ts";
import { angleTo, dist, offset, type Vec } from "./geometry.ts";
import { movePoint } from "./movement.ts";
import { emit, inWorld, type System } from "./world.ts";
import { bossOf } from "./bosses/index.ts";
import { boss } from "./director.ts";

export { MODELS } from "./models.ts";

/** Disengage (781): a leap of about 20 yd backwards. */
export const DISENGAGE = 781;
const RUN = 7;

/** A bot this close to a zone's middle stands in it: half a yard beyond where it hurts. */
const inside = (zone: Zone): number => zone.radius + 0.5;

/**
 * The next point on the walk from `from` to `spot`: the spot itself, or beside the first burning
 * zone the straight line crosses when the ground there is free. A line of zones with no free
 * ground beside it is crossed straight, as a player would rather than walk its length.
 */
export function around(from: Vec, spot: Vec, zones: readonly Zone[]): Vec {
  const length = dist(from, spot);
  if (length < 0.01) return spot;
  const ux = (spot.x - from.x) / length, uy = (spot.y - from.y) / length;
  let first: { along: number; side: number; zone: Zone } | null = null;
  for (const zone of zones) {
    const rx = zone.pos.x - from.x, ry = zone.pos.y - from.y;
    const along = rx * ux + ry * uy, side = rx * -uy + ry * ux;
    if (along <= 0 || along >= length || Math.abs(side) >= inside(zone) || dist(zone.pos, spot) <= inside(zone)) continue;
    if (!first || along < first.along) first = { along, side, zone };
  }
  if (!first) return spot;
  // Pass on the side the line already leans to (the zone's middle on the other side of it).
  const sign = first.side >= 0 ? -1 : 1;
  const pass = inside(first.zone) + 1;
  const point = { x: first.zone.pos.x + -uy * sign * pass, y: first.zone.pos.y + ux * sign * pass };
  return zones.some((z) => dist(z.pos, point) <= inside(z)) ? spot : point;
}

/**
 * Where a bot standing in a burning zone steps out to. Like mod-playerbots' flee
 * (MovementActions.cpp BestPositionFor…ToFlee: left, right, ahead or away, radius + 1 from the
 * middle), with two differences, because our walk to the spot follows straight after:
 * - a point inside another zone is never taken, so a line of zones is left sideways rather than walked along;
 * - with a spot to reach, the point nearest the spot is taken, so the walk there does not lead back in
 *   (the module keeps its recent flee directions for 5 s for the same reason, CheckLastFlee).
 * Without a spot, the bot steps away from the middle. If every point burns, it crosses towards the spot.
 */
export function exit(from: Vec, fire: Zone, spot: Vec | null, zones: readonly Zone[]): Vec {
  const out = inside(fire) + 1.5;
  const away = angleTo(fire.pos, from) || fire.facing + Math.PI / 2;
  if (!spot) return offset(fire.pos, away, out);
  const ahead = angleTo(fire.pos, spot);
  const points = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2].map((turn) => offset(fire.pos, ahead + turn, out));
  points.push(offset(fire.pos, away, out));
  const clear = points.filter((p) => !zones.some((z) => dist(z.pos, p) <= inside(z)));
  if (!clear.length) return points[0]!;
  return clear.reduce((best, p) => (dist(p, spot) < dist(best, spot) ? p : best));
}

/** Disengage away from `from`: the leap backwards (its spell, then a 20 yd move at 30 yd/s). */
function disengage(world: World, bot: Unit, from: Unit): void {
  emit(world, { e: "spell", unit: bot.id, spell: DISENGAGE, target: null });
  movePoint(world, bot, offset(bot.pos, angleTo(from.pos, bot.pos), 20), 30, DISENGAGE);
}

export const bots: System = (world) => {
  const run = world.run, b = boss(world);
  if (!run || !b || !world.boss) return;
  const module = bossOf(world.boss);
  const seconds = world.step / 1000;
  const fighting = world.combatStart !== null && !run.counting;
  // The same for every bot this step (bots only walk and hit; a unit they kill stays in its pool and
  // is skipped below, as before): the kill order's candidates, the pursuits, the burning ground.
  const pools = module.targets.map((rule) => ({ rule, units: inWorld(world).filter((u) => u.kind === rule.unit && u.alive) }));
  const pursuits = module.pursuits(world);
  const zones = module.zones(world);
  for (const bot of inWorld(world)) {
    if (bot.kind !== "player" || !bot.alive || !bot.role || bot.ai.controlled) continue;
    if (module.incapacitating.some((spell) => hasAura(bot, spell))) continue;
    const order = run.orders[bot.id];

    // The reaction the placement names, once per pursuit at this bot (the module's ReactToCharge).
    if (order?.react !== undefined) {
      const reaction = module.reactions[order.react];
      if (!reaction) throw new Error(`boss module "${module.id}" has no reaction "${order.react}"`);
      const pursuit = pursuits.find((p) => p.target === bot.id);
      const source = pursuit && world.units[pursuit.source]!;
      if (pursuit && source && run.reacted[bot.id] !== pursuit.key && dist(source.pos, bot.pos) <= (order.reactDistance ?? 10)) {
        run.reacted[bot.id] = pursuit.key;
        disengage(world, bot, source);
        continue;
      }
    }

    // The reflex the playbook allows ("avoid aoe"): out of burning ground.
    const fire = zones.find((z) => dist(z.pos, bot.pos) <= inside(z));
    const walking = order && dist(bot.pos, order.spot) > order.leash;
    if (fire && (world.playbook?.allow ?? ["avoid aoe"]).includes("avoid aoe")) {
      if (bot.move.kind !== "point" || bot.move.id !== 2) movePoint(world, bot, exit(bot.pos, fire, walking ? order.spot : null, zones), RUN, 2);
    } else if (walking) {
      const to = around(bot.pos, order.spot, zones);
      const heading = bot.move.kind === "point" ? bot.move.to : null;
      if (!heading || dist(heading, to) > 0.5) movePoint(world, bot, to, RUN, 1);
    }

    if (!fighting) continue;
    const model = MODELS[bot.role];
    if (model.hps > 0) {
      const hurt = inWorld(world)
        .filter((u) => u.kind === "player" && u.alive && u.hp < u.maxHp && dist(u.pos, bot.pos) <= model.range)
        .sort((x, y) => x.hp / x.maxHp - y.hp / y.maxHp || x.id - y.id)[0];
      if (hurt) heal(world, bot, hurt, 0, model.hps * seconds);
      continue;
    }
    // The module's kill order before the boss: the first rule for its role with a unit in reach, the
    // nearest of them (mod-playerbots' "icc spike"). One out of reach is the playbook's to send someone
    // to (a reach rule such as far-spike).
    let chosen: Unit | undefined;
    for (const { rule, units } of pools) {
      if (!rule.roles.includes(bot.role)) continue;
      chosen = units.filter((u) => inReach(bot, u)).sort((x, y) => dist(x.pos, bot.pos) - dist(y.pos, bot.pos) || x.id - y.id)[0];
      if (chosen) break;
    }
    const target: Unit = chosen ?? b;
    if (!target.alive || !inReach(bot, target)) continue;
    const amount = model.dps * seconds;
    // Damage dealers watch their threat (mod-playerbots' threat strategy): never above 90 % of the
    // tank's who has him, so the tank keeps him and they wait a moment after the pull.
    if (target === b && bot.role !== "tank" && b.target !== null && world.units[b.target]?.role === "tank") {
      const tankThreat = b.threat[b.target] ?? 0;
      if ((b.threat[bot.id] ?? 0) + amount * model.threat > 0.9 * tankThreat) continue;
    }
    dealDamage(world, bot, target, 0, amount);
    // Only the main tank (the playbook's first tank slot, the raid's main-tank mark) plays for threat;
    // the off tank does not take him off it (the module's MEMBER_FLAG_MAINTANK fix).
    const threatFactor = bot.role === "tank" && bot.id !== run.puller ? 1 : model.threat;
    if (target === b) addThreat(b, bot, amount * threatFactor);
  }
};
```

Why this is the same as before, line by line:
- `inside(zone)` is 3 + 0.5 = 3.5, the old `FIRE`.
- The pass distance is 3.5 + 1 = 4.5, the old `FIRE + 1`.
- `exit`'s `out` is 3.5 + 1.5 = 5, the old `FIRE + 1.5`. All three are exact in floating point.
- The pursuit's `key` is `stormCharges(b)` at the start of the step, as `run.reacted` compared before; nothing in the bot loop changes the charge count.
- The healers' scan now walks `inWorld(world)` instead of `world.units`. Only despawned Coldflame units drop out, and they are never players.

- [ ] **Step 3: Run the tests and the reference runs**

Run: `npx tsc --noEmit -p .`
Expected: no output.

Run: `node --test tests/engine-bots.test.ts`
Expected: PASS.

Run: `node tools/golden.ts`
Expected: `all 36 runs identical`. If not, compare the first differing run's events against the last commit (`git stash`, `node tools/golden.ts`, `git stash pop`) and find the step where they part. Do not write new hashes.

- [ ] **Step 4: Commit (with the owner's go-ahead)**

```powershell
git add src/engine/bots.ts tests/engine-bots.test.ts
git commit -m "Bots read zones, pursuits, incapacitating auras, targets and reactions from the boss module"
```

---

### Task 3: The director reads the module; the gate

**Files:**
- Modify: `src/engine/director.ts` (imports; `planFor` hold and leash; `mechanics`; `charging` removed)
- Modify: `src/engine/playbook.ts:45-62`

- [ ] **Step 1: The hold, the leash and the rules from the module**

In `src/engine/director.ts`, replace:

```ts
import { MARROWGAR, chargeTarget } from "./bosses/marrowgar/script.ts";
```

with nothing (delete the line).

In `planFor`, after `if (!resolved) return null;` and `const { place } = resolved;`, add:

```ts
  const module = bossOf(world.boss!);
```

Replace:

```ts
  const storm = hasAura(b, MARROWGAR.spells.boneStorm);
  let spot: Vec, leash: number, mode: string = place.mode, why: Why;
```

with:

```ts
  let spot: Vec, leash: number, mode: string = place.mode, why: Why;
```

Replace:

```ts
  const canHold = !!place.holdBoss && b.target === unit.id && !storm;
```

with:

```ts
  const blocked = module.holdBlocked !== undefined && holds(module.holdBlocked, { world, run, boss: b, module, lead: 5 });
  const canHold = !!place.holdBoss && b.target === unit.id && !blocked;
```

Replace:

```ts
  // Ground fire by the spot: the leash widens so stepping out of it is not undone (the module's hazards).
  for (const fire of inWorld(world))
    if (fire.kind === "coldflame" && fire.alive && fire.ai.patch && dist(fire.pos, spot) < 4) { leash = Math.max(leash, 10); why.fire = true; break; }
```

with:

```ts
  // Burning ground by the spot (within a yard of where it hurts): the leash widens so stepping out of
  // it is not undone (the module's hazards). `why.fire` keeps its name until the format change (plan C).
  for (const zone of module.zones(world))
    if (dist(zone.pos, spot) < zone.radius + 1) { leash = Math.max(leash, 10); why.fire = true; break; }
```

Replace the whole `mechanics` function and the `charging` export below it (from the `/**` comment above `export function mechanics` to the end of the file) with:

```ts
/**
 * The mechanic rules over a stage's order (docs/TRAINING-DESIGN.md §2.4: a rule wins over the stage).
 * Each playbook rule kind is one of the boss module's engine rules:
 * - `reach` (Marrowgar's far-spike): the nearest living unit of the rule's kind the bot cannot hit from
 *   its stage spot; it stands 3 yd inside its reach on the side towards that spot, so the walk there and
 *   back is short. The stage's order comes back by itself once that unit is dead. Its `why` keeps the
 *   kind "spike" until the format change (plan C).
 */
export function mechanics(world: World, run: RunState, book: Playbook, unit: Unit, order: Order): Order {
  const slot = run.slotOf[unit.id];
  const heroic = isHeroic(world);
  const module = bossOf(world.boss!);
  for (const rule of book.mechanics ?? []) {
    if (!slot || !rule.slots.includes(slot) || (rule.difficulty && (rule.difficulty === "heroic") !== heroic)) continue;
    const def = module.mechanics[rule.kind];
    if (!def) throw new Error(`boss module "${module.id}" has no mechanic rule "${rule.kind}"`);
    const far = inWorld(world)
      .filter((u) => u.kind === def.unit && u.alive && !inReach(unit, u, order.spot))
      .sort((x, y) => dist(x.pos, unit.pos) - dist(y.pos, unit.pos) || x.id - y.id)[0];
    if (!far) continue;
    const spot = offset(far.pos, angleTo(far.pos, order.spot), Math.max(1, reach(unit, far) - 3));
    return { ...order, mode: "mechanic", rule: rule.id, spot, leash: 1.5, why: { kind: "spike", rule: rule.id } };
  }
  return order;
}
```

(The rule's units walked `world.units` before; `inWorld` leaves out only despawned Coldflame, never of the rule's kind.)

- [ ] **Step 2: Any rule name in the playbook**

In `src/engine/playbook.ts`, replace:

```ts
/**
 * A mechanic rule (docs/TRAINING-DESIGN.md §3.1): it applies on top of any stage while its condition
 * holds, and wins over the stage's order (§2.4). One kind so far, the owner's (21 Nov 2026: "spikes
 * not in the stack: the ranged always go on them"):
 * - `far-spike`: a Bone Spike its slots cannot hit from their stage spot; they walk into reach of it,
 *   kill it, and go back to the stage's spot when it dies. Version 3 writes it as a `place` anchored on
 *   the spike plus a `target` order.
 */
export interface Mechanic {
  id: string;
  kind: "far-spike";
```

with:

```ts
/**
 * A mechanic rule (docs/TRAINING-DESIGN.md §3.1): it applies on top of any stage while its condition
 * holds, and wins over the stage's order (§2.4). `kind` names one of the boss module's rules
 * (BossModule.mechanics); Marrowgar's is the owner's (21 Nov 2026: "spikes not in the stack: the
 * ranged always go on them"):
 * - `far-spike`: a Bone Spike its slots cannot hit from their stage spot; they walk into reach of it,
 *   kill it, and go back to the stage's spot when it dies. Version 3 writes it as a `place` anchored on
 *   the spike plus a `target` order.
 */
export interface Mechanic {
  id: string;
  kind: string;
```

- [ ] **Step 3: Type check, then clean up what the compiler names unused**

Run: `npx tsc --noEmit -p .`
Expected: no output. If `hasAura` is reported unused in `director.ts`, delete it from the `./combat.ts` import there. If `tests/` or `src/tactics` used `Mechanic["kind"]` as a literal, keep their behaviour: `src/tactics/labels.ts` keys its `ruleKinds` by the string, which still works.

- [ ] **Step 4: The gate and the checks**

Run: `Get-ChildItem src/engine/bots.ts,src/engine/director.ts | Select-String -SimpleMatch 'bosses/marrowgar'`
Expected: no output (no import of Marrowgar's script is left in the bots or the director).

Run: `node tools/golden.ts`
Expected: `all 36 runs identical`.

Run: `npm test`
Expected: all pass (2 skipped).

- [ ] **Step 5: The editor in the browser**

The far-spike rule and the reactions are visible in the editor; check that they still behave:
1. With the preview servers `gateway` and `web` running, open `http://localhost:5174/tactics.html?locale=deDE&start=spikes&mode=10n&seed=7` in a tab of your own.
2. Click the rule "Stachel außerhalb des Stacks (Fernkampf)" in the left list, then a moment while a spike stands (the spike icons on the timeline). The ranged bots stand by the spike, and their reason reads as before.
3. Check the console: no errors other than the known 404s for missing map files.

- [ ] **Step 6: Commit (with the owner's go-ahead)**

```powershell
git add src/engine/director.ts src/engine/playbook.ts
git commit -m "Director: hold, burning-ground leash and mechanic rules from the boss module; no Marrowgar in bots or director"
```

---

## After this plan

- **Plan B2 (spec step 4):**
  - unit flags `entry` and `attackable` replace the kind tests in `abilities.ts` (threat on `kind === "boss"`, enemies `!== "player" && !== "coldflame"`), `training/unitObject.ts`, `Looks.ts`, `tactics/frameUnits.ts` and `training/main.ts`;
  - the optional `z`, `fly`, `dist3` and `to.z` in units, moves, events and frames, absent while undefined, so the hashes stay.
- **Plan B3 (step 5):**
  - starts with labels and recipes, so `Start` becomes a string;
  - `RoomDef` with `home`, `entrance`, `floor`, `probe`, `cut`, `lines` and the optional `ground`, replacing `MARROWGAR.gateX`, `entranceOf`'s literal and the floor literals in the pages;
  - the cap from the module instead of `FIGHT_CAP`.
- **Marrowgar left in the engine after B1:** the recording's `patches`, `charge` and summary checks (plan C's format change), and `scenario.ts`'s `"normal"`-phase facing for later starts (B3).
