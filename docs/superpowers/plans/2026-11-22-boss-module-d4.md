# Boss module plan D4: Lady Deathwhisper's phase 2 (spec step 10)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Her phase 2 in 10-player normal:
- Frostbolt, which the bots interrupt;
- Frostbolt Volley;
- Touch of Insignificance, at whose stacks the tanks swap;
- the Vengeful Shade, which hunts a player who runs from it.

Two new starts, "phase 2" and "wave", let the owner practise those moments.

**Architecture:** The engine pieces are built once (spec §3), and her module only names its spells.
- **Aura stacks and threat:** `Aura.stacks?` and `Aura.threat?` (SPELL_AURA_MOD_THREAT, percent per stack). `addThreat` applies the threat factor of the holder's auras. Today no aura carries one, so Marrowgar's runs stay identical.
- **Three new rule kinds** (`MechanicDef` becomes a union), handled by the bots for the playbook's slots:
  - `interrupt`: the module's spells; a bot of the rule's slots with a ready class interrupt in reach interrupts the cast once it has run 0.5 s [I];
  - `taunt-at-stacks`: the module's aura; a tank of the rule's slots taunts the boss off the other tank once that tank holds the playbook's `stacks` of it;
  - the existing `reach`.
- **A new reaction capability, `flee`:** a bot whose pursuer is within the placement's react distance runs away from it, to a point on the room's floor, and does nothing else while it flees.
- **The main tank becomes run state** (`RunState.mainTank`, the puller at first). It is the one tank that plays for threat on the boss, and it changes with a swap. Before, that was always the puller.
- **A new stream event,** `{ e: "interrupt", unit, by, spell }`.

**AzerothCore** (`boss_lady_deathwhisper.cpp`):
- **At the break (l.320–325):**
  - Frostbolt at 10–12 s, then every 12 s;
  - Frostbolt Volley at 19–21 s, then every 13–15 s;
  - Touch of Insignificance at 6–9 s, then every 6–9 s;
  - Summon Shade at 12–15 s, then every 12 s;
  - in heroic also taunt immunity and phase-2 waves (step 11).
- **Frostbolt (l.433–436):** on her victim.
- **Touch (l.441–444):** on her victim.
- **Summon Shade (l.449–465):** on 1 (10N) random player who is not her victim (NonTankTargetSelector).
- **The Shade's first target (l.473–486):** the player nearest to it who is not her victim. It despawns after 30 s.
- **npc_vengeful_shade (l.904–960):**
  - rooted for 2 s, then it chases its target (threat 1000000);
  - its first swing is after 2 s;
  - a melee hit procs Vengeful Blast (71494 → 71544) on its target, and it despawns 0.5 s later;
  - it also despawns when its victim is no longer its target.

**Spell.dbc** (`tools/spell-dump.ts`):
- **Frostbolt 71420:** 2 s cast, 40950–43050, plus a 4 s slow (−50 %).
- **Frostbolt Volley 72905:** instant, 8550–10450 to everyone within 200 yd, plus a 4 s slow (−30 %).
- **Touch of Insignificance 71204:** 30 s, −20 % threat (aura 10) per stack, up to 5 stacks (StackAmount 5).
- **Vengeful Blast 71544:** 17853–19147.
- **Summon Spirit 71363:** the Shade's arrival (trigger missile 71426).
- **The Vengeful Shade 38222:** speed_run 0.75 (5.25 yd/s), not attackable (unit_flags 0x2000002), display 31553.

**Class interrupts** (Spell.dbc, range and cooldown; `CategoryRecoveryTime` where RecoveryTime is 0):

| Interrupt | Range | Cooldown |
| --- | --- | --- |
| Mind Freeze 47528 | 5 yd | 10 s |
| Kick 1766 | 5 yd | 10 s |
| Pummel 6552 | 5 yd | 10 s |
| Counterspell 2139 | 30 yd | 24 s |
| Silencing Shot 34490 | 35 yd | 20 s |
| Spell Lock 19647 | 30 yd | 24 s |
| Wind Shear 57994 | 25 yd | 6 s |

**Left out [I]:**
- the slows of Frostbolt and the Volley;
- the school lockout after an interrupt (her next Frostbolt comes 12 s after the last anyway);
- where exactly a Shade appears: at its target, where Summon Spirit's missile lands within 12 yd.

**Guides:**
- Interrupt Frostbolt every time.
- The off tank takes over when Touch's stacks become "too much"; no guide gives a number. The playbook's 3 is a starting value for the owner.
- Run from the Shades.
- The Volley needs only healing.
- In 10N no adds come in phase 2.

(Sources: Warcraft Tavern Lady Deathwhisper 10, WoW.com 2010-06 and 2010-01.)

---

### Task 1: `tools/spell-dump.ts` prints what the plan read

- [ ] Add `categoryRecovery: text.categoryRecoveryTime, stacks: text.stackAmount` to the printed JSON.

### Task 2: Aura stacks and threat factors

**Files:** `src/engine/types.ts`, `src/engine/combat.ts`; test `tests/engine-combat.test.ts` (append).

- [ ] **Step 1: Test**

```ts
test("an aura's stacks and its threat factor: −20 % per stack of Touch of Insignificance, at most 5", () => {
  const w = createWorld({ seed: 1, difficulty: "10n" });
  const boss = addUnit(w, { kind: "boss", name: "B", pos: { x: 0, y: 0 } });
  const tank = addUnit(w, { kind: "player", name: "T", pos: { x: 1, y: 0 } });
  addThreat(boss, tank, 100);
  for (let i = 0; i < 7; i++) addStack(w, tank, 71204, 30000, boss, 5, -20);
  assert.equal(stacksOf(tank, 71204), 5);
  addThreat(boss, tank, 100);
  assert.equal(boss.threat[tank.id], 100);
  removeAura(w, tank, 71204);
  addStack(w, tank, 71204, 30000, boss, 5, -20);
  addThreat(boss, tank, 100);
  assert.equal(boss.threat[tank.id], 180);
});
```

Add the imports the test file lacks.

- [ ] **Step 2: Code**
  - `types.ts`, in `Aura`: add `stacks?: number;`, with the doc "Its applications (StackAmount), when it stacks.", and `threat?: number;`, with the doc "Threat the holder causes, in percent per stack (SPELL_AURA_MOD_THREAT).".
  - `combat.ts`:

```ts
/** The holder's threat factor from its auras (SPELL_AURA_MOD_THREAT): 1 + percent × stacks, never below 0. */
function threatFactor(unit: Unit): number {
  let factor = 1;
  for (const aura of unit.auras) if (aura.threat !== undefined) factor *= Math.max(0, 1 + (aura.threat * (aura.stacks ?? 1)) / 100);
  return factor;
}

export function addThreat(creature: Unit, unit: Unit, amount: number): void {
  creature.threat[unit.id] = (creature.threat[unit.id] ?? 0) + amount * threatFactor(unit);
}

/** One more application of a stacking aura (up to `max`), its duration refreshed; `threat`: its threat percent per stack. */
export function addStack(world: World, unit: Unit, spell: number, durationMs: number, source: Unit, max: number, threat?: number): void {
  const existing = unit.auras.find((aura) => aura.spell === spell);
  if (existing) {
    existing.until = world.time + durationMs;
    existing.stacks = Math.min(max, (existing.stacks ?? 1) + 1);
    emit(world, { e: "aura", unit: unit.id, spell, on: true, source: source.id, stacks: existing.stacks });
    return;
  }
  unit.auras.push({ spell, until: world.time + durationMs, source: source.id, stacks: 1, ...(threat !== undefined ? { threat } : {}) });
  emit(world, { e: "aura", unit: unit.id, spell, on: true, source: source.id, stacks: 1 });
}

export const stacksOf = (unit: Unit, spell: number): number => {
  const aura = unit.auras.find((a) => a.spell === spell);
  return aura ? aura.stacks ?? 1 : 0;
};
```

  - `stream.ts`: the `aura` event gains `stacks?: number`.
  - Run the test, `npm run typecheck`, and `node tools/golden.ts`, which must stay identical.

### Task 3: The interrupt event, the main tank, the rule kinds' types

**Files:** `src/engine/stream.ts`, `src/engine/types.ts`, `src/engine/director.ts` (`newRunState`), `src/engine/boss.ts`, `src/engine/playbook.ts`, `src/tactics/Lists.ts`, `src/tactics/Inspector.ts`, `src/tactics/labels.ts`.

- [ ] **`stream.ts`:** add `| { t: number; e: "interrupt"; unit: number; by: number; spell: number }`.
- [ ] **`types.ts` `RunState`:** add `/** The tank who plays for threat on the boss: the puller, then whoever swapped onto him (taunt-at-stacks). */ mainTank: number | null;`. `newRunState` sets it to `null`. `buildScenario` sets `run.mainTank = run.puller` next to the puller. `bots.ts` reads `run.mainTank` where it read `run.puller` for the boss's threat factor.
- [ ] **`boss.ts`:**

```ts
/** A playbook rule kind as an engine rule. */
export type MechanicDef =
  /** Into reach of the nearest unit of these kinds out of reach from the stage spot. */
  | { rule: "reach"; units: readonly string[]; label: Words }
  /** Its slots interrupt these casts of the boss (the module's spell names) with their class interrupt. */
  | { rule: "interrupt"; spells: readonly string[]; icon: string; label: Words }
  /** A tank of its slots taunts the boss off the other tank once that one holds the playbook's `stacks` of this aura. */
  | { rule: "taunt-at-stacks"; aura: string; icon: string; label: Words };
```

  `ReactionDef.capability` becomes `"disengage" | "flee"`.
- [ ] **`playbook.ts` `Mechanic`:** add `/** taunt-at-stacks: at this many stacks the other tank taunts. */ stacks?: number;`.
- [ ] **`director.ts` `mechanics`:** skip a rule whose def is not `reach` (`if (def.rule !== "reach") continue;`).
- [ ] **Users of `units`:**
  - `Lists.ts`: the icon key is `def.rule === "reach" ? def.units[0] : def.icon`.
  - `Inspector.ts` `#renderRule`, for `taunt-at-stacks`: add a number field `l.ruleStacks` writing `rule.stacks`, 1–5, default 3.
  - `labels.ts`: `ruleStacks: "Taunt at stacks"` / `"Spotten ab Stapeln"`, also in `docs/BROWSER-TEXT.md`.
- [ ] `npm run typecheck`, golden identical.

### Task 4: The bots: interrupt, taunt at stacks, flee

**Files:** `src/engine/bots.ts`.

- [ ] **Interrupts:**

```ts
/** The class interrupts (Spell.dbc: range, and the cooldown from RecoveryTime or CategoryRecoveryTime). */
export const INTERRUPT: Record<string, { spell: number; range: number; cooldown: number }> = {
  deathknight: { spell: 47528, range: 5, cooldown: 10000 },  // Mind Freeze
  rogue: { spell: 1766, range: 5, cooldown: 10000 },         // Kick
  warrior: { spell: 6552, range: 5, cooldown: 10000 },       // Pummel
  mage: { spell: 2139, range: 30, cooldown: 24000 },         // Counterspell
  hunter: { spell: 34490, range: 35, cooldown: 20000 },      // Silencing Shot
  warlock: { spell: 19647, range: 30, cooldown: 24000 },     // Spell Lock (the felhunter's)
  shaman: { spell: 57994, range: 25, cooldown: 6000 },       // Wind Shear
};
/** [I] How long a bot takes to react to a cast it should interrupt (ms). */
const INTERRUPT_DELAY = 500;
```

  Once per step, before the bots' loop, for each rule of the playbook whose def is `interrupt`:
  - find the boss's cast if its spell is one of the def's spells (`module.spells[name]`) and it has run at least `INTERRUPT_DELAY` (`cast.until − world.time ≤ castMs − 500`). Read `castMs` from the last `cast` event of the boss, as the HUD does, or keep `startedAt` on the cast (`Unit.cast.started?`). Do the latter: `startCast` sets `started: world.time`; `Unit.cast` gains `started?: number`.
  - The first bot in the rule's slots (by unit id) qualifies when it is:
    - alive and not incapacitated;
    - of a class with an interrupt that is ready (`bot.ai.interruptReady ≤ world.time`);
    - within the interrupt's range plus both hitboxes (5 yd means melee range, `meleeRange`).
  - That bot:
    - emits `spell` (its interrupt, at the boss);
    - sets `boss.cast = null`;
    - emits `{ e: "interrupt", unit: boss.id, by: bot.id, spell: cast.spell }`;
    - sets `bot.ai.interruptReady = world.time + cooldown`.

  One interrupt per cast.

  - **Taunt at stacks.** In the tank's part, before the loose-unit taunt: for a rule of kind `taunt-at-stacks` whose slots hold this bot:
    - read `holder = boss.target`;
    - if the holder is a tank, not this bot, with `stacksOf(holder, aura) >= (rule.stacks ?? 3)`, and this bot has fewer stacks than that, and its taunt is ready:
      - emit its taunt spell;
      - `taunt(world, bot, boss, spell)`;
      - set `run.mainTank = bot.id`;
      - start the taunt cooldown.
- [ ] **Flee.** In the reaction block, for a reaction whose capability is `flee`:
  - while a pursuit at this bot has its source within `order.reactDistance`, the bot moves (move id 3, run speed) away from the source;
  - the point lies 12 yd from the bot, in one of eight directions that takes it at least 9 yd farther from where the source is now (the 9 yd a Shade covers while the bot runs 12) and lands on the room's floor;
  - of those, it takes the one nearest the bot's own spot, so it kites round its place. Found in the first runs: running straight away took healers 100–140 yd from their tanks;
  - the bot then `continue`s (no attack, no stage walk);
  - `reacted` stays the disengage's once-per-key.
  - A flight under way holds while its point still leads away from the hunter. Found: re-picking every step flipped between two equal points and left the bot standing.
  - While the hunter still hunts it but is farther than the react distance, the bot kites. It does not walk back to its spot, which lies towards the hunter, but stands and fights. Found in the first runs: walking back led healers into the Shades again and again.
- [ ] `npm run typecheck`, `node --test tests/engine-bots.test.ts`, golden identical.

### Task 5: Her phase 2

**Files:** `src/engine/bosses/deathwhisper/script.ts`, `index.ts`; `server/playbooks/deathwhisper.json`.

- [ ] **Script:**
  - Spells: `frostbolt: 71420`, `frostboltVolley: 72905`, `touchOfInsignificance: 71204`, `summonShade: 71363`, `vengefulBlast: 71544`.
  - Events: `EVENT_FROSTBOLT = 13`, `EVENT_FROSTBOLT_VOLLEY = 14`, `EVENT_TOUCH = 15`, `EVENT_SUMMON_SHADE = 16`.
  - `breakBarrier` schedules the four with their ranges from now.
  - `execute`:
    - Frostbolt: `startCast` 2000 on her victim, then repeat 12 s.
    - Volley: emit `spell`, then 8550–10450 to every living player within 200 yd (all of them), then repeat 13–15 s.
    - Touch: emit `spell`, then `addStack(world, victim, 71204, 30000, boss, 5, -20)`, then repeat 6–9 s.
    - Summon Shade: emit `spell` 71363 at a random living player who is not her victim; spawn the Shade there; then repeat 12 s.
  - The cast's end: Frostbolt deals 40950–43050 to its target.
  - **The Shade** (`kind: "shade"`, name "Vengeful Shade", level 80, combat reach 1.5, run speed 7 × 0.75, max health 1, not attackable):
    - its `ai` holds `script: "shade"`, `target` (the player nearest it who is not her victim), `rootedUntil: t + 2000`, `swingAt: t + 2000`, `until: t + 30000`, `blasted: null`;
    - `shadesAI` each step:
      - despawn at `until`, at `blasted + 500`, or when the target is dead;
      - while rooted, nothing;
      - else `chase` the target;
      - when the target is within melee range and the swing is due, emit `spell` 71544 and deal 17853–19147, then set `blasted = t` and stop moving.
  - Her `engage` reads `world.run?.start`:
    - `"phase-two"` breaks the barrier at once after the engage (`breakBarrier`, power 0);
    - `"wave"` schedules the first wave at 0 instead of 5000.
- [ ] **Module:**
  - `units.shade = { entry: 38222, display: 31553, attackable: false, staysDead: false }`;
  - `systems.ai` gains `shadesAI`;
  - `pursuits`: each living Shade past its root with its target, `key` its unit id;
  - `reactions`: `{ "flee-shade": { capability: "flee", on: "pursuit", label: { enGB: "Run from the Vengeful Shade", deDE: "Vor dem Rachsüchtigen Schatten weglaufen" } } }`, with the label using `{unit:38222}`;
  - `mechanics` gains:
    - `"interrupt-frostbolt": { rule: "interrupt", spells: ["frostbolt"], icon: "frostbolt", label: … }`;
    - `"swap-touch": { rule: "taunt-at-stacks", aura: "touchOfInsignificance", icon: "touch", label: … }`;
  - `show`:
    - `casts` + Frostbolt;
    - `hud` + Frostbolt, Touch, Volley;
    - icons `frostbolt`, `touch` and `shade: 71544`;
    - `timeline` + Frostbolt as a bar (`#7fb6ff`);
  - `checks`:
    - `frostbolts` (Frostbolt damage events on players, bad 0, sum);
    - `interrupts` (interrupt events, count);
    - `shadeHits` (Vengeful Blast damage events, bad 0, sum);
  - `starts`:
    - `{ id: "wave", label: { words: { enGB: "A wave of cultists", deDE: "Eine Welle von Kultisten" } }, countdown: 3000, holds: "wave-soon" }`;
    - `{ id: "phase-two", label: { words: { enGB: "Phase 2", deDE: "Phase 2" } }, countdown: 3000, holds: "phase-two" }`.

    `holds` stands the raid as that stage has it through the countdown. The director forces a start's `holds` trigger while the countdown runs, whatever its condition says (`triggerHolds`, director.ts l.78–79), so `phase-two` holds before the pull too.
- [ ] **Playbook** (`server/playbooks/deathwhisper.json`):
  - mechanics:
    - `interrupt` for `melee, ranged` ("Interrupt Frostbolt" / "Frostblitz unterbrechen");
    - `swap-touch` for `mt, ot` with `stacks: 3` ("Tank swap on Touch" / "Tankwechsel bei Berührung");
  - phase-two placements:
    - mt fixed (−626, 2210) and ot fixed (−626, 2213), both in front of her: whoever she turns to holds her;
    - melee `boss` 7 yd 180°;
    - ranged, healers and hunters at the stack;
    - every slot `react: "flee-shade", reactDistance: 12`.

### Task 6: Tests and check

**Files:** `tests/engine-deathwhisper.test.ts` (append).

- [ ] **Tests:**
  - the phase-two start: the barrier is gone at the engage, the raid stands at the phase-two spots;
  - Frostbolt is cast at 10–12 s and interrupted by a melee bot (an `interrupt` event, no Frostbolt damage);
  - Touch stacks on the main tank, and at 3 stacks the off tank taunts (her target changes, `run.mainTank` changes);
  - a Shade spawns at 12–15 s, is rooted 2 s, its target runs (moves away), and it despawns without a blast in most seeds;
  - a whole 10N pull run on seeds 1–3: she dies, `frostbolts` ≤ 1 and `shadeHits` ≤ 2 per run, no player dies of Frostbolt.

  Measure first (a 6-seed table as in D2); a figure that fails is a finding to read, not a threshold to move.
- [ ] `npm run typecheck`, `npm test`, golden identical, the gate.
- [ ] **Browser, the editor:**
  - the two new rules (with the stacks field) and the two new starts in deDE and enGB;
  - a phase-two preview shows the Shades and the swaps;
  - the results show the new checks.
- [ ] **Browser, the training page:** the "Phase 2" start runs, she casts Frostbolt, and it is interrupted (the cast bar stops).
- [ ] `docs/NIGHT-REPORT.md`; ask the owner to commit.
