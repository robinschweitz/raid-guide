# Boss module plan D1: what Lady Deathwhisper needs from the engine

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Spec step 9 splits in two. D1 (this plan) adds the four engine pieces her fight needs. D2 then builds her module (10N phase 1: Mana Barrier, Shadow Bolt, Death and Decay, the waves, the fanatics and adherents, Empower Cultist). The four pieces:
- threat for any attackable unit;
- a damage hook a boss module owns (her Mana Barrier's break, `DamageTaken` l.299–331);
- a unit's power (her mana, the barrier);
- the playbook's kill order (decision 5).

**Architecture:**
- **Damage hook.** `BossModule.hooks.damage(world, source, unit, amount)` returns the damage that lands, as AzerothCore's `CreatureAI::DamageTaken` changes `damage` in place.
  - `combat.ts` cannot import the registry: the registry imports the scripts, and they import `combat.ts`. That is the same cycle as plan B3's.
  - So the hooks live in a plain table, `src/engine/hooks.ts`, keyed by boss id. The registry fills it.
- **Power.** `Unit.power` / `Unit.maxPower` are optional. They stay absent from frames and JSON while undefined.
- **Threat.** Bots add threat to whatever attackable unit they hit, not only the boss. The damage dealers' threat cap (90 % of the tank's) applies to any target a tank holds.
- **Kill order.** `Playbook.targets` (slots per unit kind) replaces the module's default kill order (`BossModule.targets`, by role) when the playbook names one.

Marrowgar's golden playbook names no targets and his module has no hook, so the 36 reference runs stay identical. Threat on his spikes is new state, but nothing reads it: spikes hold their victim (`ai.impaled`) and never pick one by threat. The golden check proves that.

**Tech Stack:** TypeScript, node:test, `tools/golden.ts`.

**AzerothCore:**
- `CreatureAI::DamageTaken(attacker, damage&, …)` runs from `Unit::DealDamage` with the damage after mitigation.
- `ThreatMgr` keeps a list on every creature in combat.
- mod-playerbots' threat strategy (`ThreatMultiplier`) watches the current target's tank, whatever the target is.

---

### Task 1: The damage hook

**Files:**
- Create: `src/engine/hooks.ts`
- Modify: `src/engine/boss.ts` (`BossModule.hooks?`), `src/engine/bosses/index.ts` (fill the table), `src/engine/combat.ts` (`dealDamage`)
- Test: `tests/engine-hooks.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, addUnit } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { damageHooks } from "../src/engine/hooks.ts";
import { BOSSES } from "../src/engine/bosses/index.ts";

test("a boss module's damage hook decides what lands (DamageTaken); without one the damage lands as dealt", () => {
  const w = createWorld({ seed: 1, difficulty: "10n" });
  const player = addUnit(w, { kind: "player", name: "P", pos: { x: 0, y: 0 } });
  const boss = addUnit(w, { kind: "boss", name: "B", pos: { x: 1, y: 0 }, maxHp: 1000 });
  dealDamage(w, player, boss, 0, 100);
  assert.equal(boss.hp, 900);
  w.boss = "hook-test";
  damageHooks["hook-test"] = (_world, _source, unit, amount) => (unit.kind === "boss" ? amount / 2 : amount);
  try {
    dealDamage(w, player, boss, 0, 100);
    assert.equal(boss.hp, 850);
    const last = w.events.at(-1)!;
    assert.deepEqual(last.e === "damage" ? last.amount : null, 50);
  } finally {
    delete damageHooks["hook-test"];
  }
});

test("the registry puts every module's damage hook in the table", () => {
  for (const module of Object.values(BOSSES)) assert.equal(damageHooks[module.id], module.hooks?.damage);
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `node --test tests/engine-hooks.test.ts`
Expected: FAIL, cannot find module `src/engine/hooks.ts`.

- [ ] **Step 3: `src/engine/hooks.ts`**

```ts
// The boss modules' hooks into the engine's own rules, by boss id (World.boss). The registry
// (bosses/index.ts) fills the table and combat.ts reads it. It is a table rather than an import of
// the registry, because the registry imports the scripts and they import combat.ts.

import type { Unit, World } from "./types.ts";

/**
 * CreatureAI::DamageTaken (Unit::DealDamage, after mitigation): the damage that lands on `unit`
 * from `source`. The module may lower it or act on it (Deathwhisper's Mana Barrier breaks).
 */
export type DamageHook = (world: World, source: Unit, unit: Unit, amount: number) => number;

export const damageHooks: Record<string, DamageHook> = {};
```

- [ ] **Step 4: `BossModule.hooks`** in `src/engine/boss.ts`, after `systems`:

```ts
  /** His hooks into the engine's rules (the registry puts them in hooks.ts's tables). */
  hooks?: { damage?: DamageHook };
```

Also import `type DamageHook` from `./hooks.ts`.

- [ ] **Step 5: Fill the table** in `src/engine/bosses/index.ts`, after `BOSSES`:

```ts
// Their hooks into the engine's rules (hooks.ts): set once, as the registry is loaded.
for (const module of Object.values(BOSSES)) if (module.hooks?.damage) damageHooks[module.id] = module.hooks.damage;
```

Also import `damageHooks` from `../hooks.ts`.

- [ ] **Step 6: `dealDamage`** in `src/engine/combat.ts`:

```ts
export function dealDamage(world: World, source: Unit, unit: Unit, spell: number, amount: number): void {
  if (!unit.alive || amount <= 0) return;
  let landed = Math.round(amount * takenModifier(unit));
  // The boss module's DamageTaken (hooks.ts), after mitigation as in Unit::DealDamage.
  const hook = world.boss === undefined ? undefined : damageHooks[world.boss];
  if (hook) landed = Math.max(0, Math.round(hook(world, source, unit, landed)));
  const dealt = Math.min(unit.hp, landed);
  unit.hp -= dealt;
  emit(world, { e: "damage", source: source.id, unit: unit.id, spell, amount: dealt });
  if (unit.hp <= 0) kill(world, unit);
}
```

Also import `damageHooks` from `./hooks.ts`.

- [ ] **Step 7: Run it and see it pass**

Run: `node --test tests/engine-hooks.test.ts`
Expected: 2 pass.

### Task 2: A unit's power

**Files:**
- Modify: `src/engine/types.ts` (`Unit.power?`, `Unit.maxPower?`), `src/engine/recording.ts` (`FrameUnit`, `frameOf` exported)
- Test: `tests/engine-recording.test.ts` (add one test)

- [ ] **Step 1: Write the failing test** (append to `tests/engine-recording.test.ts`; add the imports it needs at the top)

```ts
import { frameOf } from "../src/engine/recording.ts";
import { buildScenario } from "../src/engine/scenario.ts";

test("a frame carries a unit's power only when it has some (her mana; no one of Marrowgar's fight)", () => {
  const book = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  const { world } = buildScenario({ playbook: book, seed: 1, start: "pull", difficulty: "10n" });
  assert.ok(frameOf(world).units.every((u) => !("power" in u) && !("maxPower" in u)));
  const boss = world.units.find((u) => u.kind === "boss")!;
  boss.power = 1200; boss.maxPower = 3000;
  const unit = frameOf(world).units.find((u) => u.id === boss.id)!;
  assert.deepEqual([unit.power, unit.maxPower], [1200, 3000]);
});
```

`readFileSync` and `Playbook` may already be imported in that file. Add only what is missing.

- [ ] **Step 2: Run it and see it fail**

Run: `node --test tests/engine-recording.test.ts`
Expected: FAIL, `frameOf` is not exported.

- [ ] **Step 3: The fields.** In `src/engine/types.ts`, after `maxHp` in `Unit`:

```ts
  /** Its mana (Unit::GetPower(POWER_MANA)), for a creature whose fight reads it; absent otherwise. */
  power?: number;
  maxPower?: number;
```

In `src/engine/recording.ts`, after `maxHp` in `FrameUnit`:

```ts
  /** Its mana, only when it has some (BossModule units whose fight reads it). */
  power?: number;
  maxPower?: number;
```

In `frameOf`, after `maxHp: u.maxHp,`, add `...(u.power !== undefined ? { power: u.power, maxPower: u.maxPower ?? u.power } : {}),`. Change `function frameOf` to `export function frameOf`.

- [ ] **Step 4: Run it and see it pass**

Run: `node --test tests/engine-recording.test.ts`
Expected: all pass.

### Task 3: Threat on whatever the bots hit

**Files:**
- Modify: `src/engine/bots.ts` (the damage dealers' last block)
- Test: `tests/engine-bots.test.ts` (add one test)

- [ ] **Step 1: Write the failing test** (append; `simulate` and `playbook` are already there)

```ts
test("bots put threat on any attackable unit they hit, not only the boss (10H pull: the spikes)", () => {
  const r = simulate({ playbook, seed: 1, start: "pull", difficulty: "10h", seconds: 60 });
  const spikes = new Set(eventsOf(r.events, "spawn").filter((e) => e.kind === "spike").map((e) => e.unit));
  const hits = eventsOf(r.events, "damage").filter((e) => spikes.has(e.unit));
  assert.ok(hits.length > 0, "the spikes are hit");
  // The recording keeps no threat lists: run the same world and read a spike's.
  const { world, systems } = buildScenario({ playbook, seed: 1, start: "pull", difficulty: "10h" });
  let seen = false;
  for (let t = 0; t < 60000 && !seen; t += world.step) {
    step(world, systems);
    seen = world.units.some((u) => u.kind === "spike" && u.threat.some((v) => v !== undefined && v > 0));
  }
  assert.ok(seen, "a spike has threat on its list");
});
```

Add the imports at the top: `buildScenario` from `../src/engine/scenario.ts`, `step` from `../src/engine/world.ts`, `eventsOf` from `../src/engine/stream.ts`.

- [ ] **Step 2: Run it and see it fail**

Run: `node --test tests/engine-bots.test.ts`
Expected: the new test FAILS ("a spike has threat on its list").

- [ ] **Step 3: The change.** Replace the end of the damage dealers' block in `src/engine/bots.ts`, from `const amount = model.dps * seconds;` to the loop's end:

```ts
    const amount = model.dps * seconds;
    // Damage dealers watch their threat on their target (mod-playerbots' threat strategy): never above
    // 90 % of the tank's who holds it, so the tank keeps it and they wait a moment after the pull.
    const holder = target.target === null ? undefined : world.units[target.target];
    if (bot.role !== "tank" && holder?.role === "tank") {
      const tankThreat = target.threat[holder.id] ?? 0;
      if ((target.threat[bot.id] ?? 0) + amount * model.threat > 0.9 * tankThreat) continue;
    }
    dealDamage(world, bot, target, 0, amount);
    // Threat on whatever it hits that keeps a list (ThreatMgr: every creature in combat). On the boss
    // only the main tank (the playbook's first tank slot, the raid's main-tank mark) plays for threat;
    // the off tank does not take him off it (the module's MEMBER_FLAG_MAINTANK fix).
    if (!isAttackable(world, target)) continue;
    const threatFactor = target === b && bot.role === "tank" && bot.id !== run.puller ? 1 : model.threat;
    addThreat(target, bot, amount * threatFactor);
```

Also import `isAttackable` from `./units.ts`.

The cap now reads the target's own holder. For the boss this is the old check, `b.target` being his holder. A spike has no `target` (it holds through `ai.impaled`), so no cap applies to it, as before.

- [ ] **Step 4: Run it and the reference runs**

Run: `node --test tests/engine-bots.test.ts` and `node tools/golden.ts`.
Expected: all pass, then `all 36 runs identical`. If a hash changes, find what read the spikes' threat before going on.

### Task 4: The playbook's kill order

**Files:**
- Modify: `src/engine/playbook.ts` (`Playbook.targets?`, `TargetOrder`), `src/engine/bots.ts` (the pools)
- Test: `tests/engine-bots.test.ts` (add one test)

- [ ] **Step 1: Write the failing test** (append)

```ts
test("the playbook's kill order wins over the module's: only its slots hit the units it names (10H pull)", () => {
  // Only the ranged slot on spikes: the melee, the hunters and the baits hit him instead.
  const rangedOnly = { ...structuredClone(playbook), targets: [{ unit: "spike", slots: ["ranged"] }] };
  const r = simulate({ playbook: rangedOnly, seed: 1, start: "pull", difficulty: "10h", seconds: 60 });
  const spikes = new Set(eventsOf(r.events, "spawn").filter((e) => e.kind === "spike").map((e) => e.unit));
  const slotOf = new Map(r.frames[0]!.units.map((u) => [u.id, u.slot]));
  const hitters = new Set(eventsOf(r.events, "damage").filter((e) => spikes.has(e.unit)).map((e) => slotOf.get(e.source)));
  assert.ok(hitters.size > 0, "someone hits the spikes");
  assert.deepEqual([...hitters], ["ranged"]);
});
```

The slot ids are `server/playbooks/marrowgar.json`'s (`ranged`: the ranged role's group). The tanks would not do as the named slots: the spikes impale the others, out of the tanks' melee reach.

- [ ] **Step 2: Run it and see it fail**

Run: `node --test tests/engine-bots.test.ts`
Expected: the new test FAILS (other slots hit the spikes, by the module's default order).

- [ ] **Step 3: The format.** In `src/engine/playbook.ts`, before `Playbook`:

```ts
/**
 * The owner's kill order (decision 5, 21 Nov 2026): the slots that hit units of this kind before the
 * boss, the first entry with a living unit in reach first. Absent: the boss module's default order
 * (BossModule.targets, by role).
 */
export interface TargetOrder { unit: string; slots: string[] }
```

Add this to `Playbook`, after `mechanics?`:

```ts
  /** The kill order before the boss; absent: the boss module's. */
  targets?: TargetOrder[];
```

- [ ] **Step 4: The pools** in `src/engine/bots.ts`. Replace the `pools` line:

```ts
  // The kill order: the playbook's (by slot) when it names one, else the module's (by role).
  const order = world.playbook?.targets?.map((t) => ({ unit: t.unit, applies: (bot: Unit) => t.slots.includes(run.slotOf[bot.id] ?? "") }))
    ?? module.targets.map((t) => ({ unit: t.unit, applies: (bot: Unit) => bot.role !== undefined && t.roles.includes(bot.role) }));
  const pools = order.map((rule) => ({ rule, units: inWorld(world).filter((u) => u.kind === rule.unit && u.alive) }));
```

In the loop, replace `if (!rule.roles.includes(bot.role)) continue;` with `if (!rule.applies(bot)) continue;`.

- [ ] **Step 5: Run it and the reference runs**

Run: `node --test tests/engine-bots.test.ts` and `node tools/golden.ts`.
Expected: all pass, `all 36 runs identical`.

### Task 5: Check and record

- [ ] **Step 1:** `npm run typecheck`, `npm test`, `node tools/golden.ts`.
- [ ] **Step 2:** In the browser, the tactics editor and the training page for Marrowgar run as before (no errors; a 10H preview's spikes die).
- [ ] **Step 3:** Add a D1 entry to `docs/NIGHT-REPORT.md`. Note there that the editor does not show or edit `targets` yet (plan D2 adds it with her fight, the first playbook that needs one).
- [ ] **Step 4:** Ask the owner to commit.
