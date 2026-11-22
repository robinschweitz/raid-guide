# Boss module plan D2: Lady Deathwhisper, 10-player normal, phase 1

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Her fight runs in the engine: the Mana Barrier, Shadow Bolt, Death and Decay, the waves of Cult Fanatics and Cult Adherents, Empower Cultist (Dark Martyrdom, Dark Transformation, Dark Empowerment) and the adds' own spells. The barrier then breaks into phase 2, where she melees. Phase 2's spells are spec step 10. A first playbook follows the guides. The pages show her fight; her mana bar in the HUD and the editor's kill-order list are plan D3.

**Architecture:**
- Her module, `src/engine/bosses/deathwhisper/{index,script}.ts`, is built on D1's pieces:
  - the damage hook carries the barrier, the Determination auras by the source's role (decision 7) and Shroud of the Occult's absorb;
  - `Unit.power` holds her mana;
  - threat goes on every add;
  - the playbook names the kill order.
- Three engine changes, none of them about her:
  - Units stand on the room's floor from their spawn. The scenario sets their `z` when the room has a ground.
  - A tank bot taunts a unit of its kill order that attacks someone who is not a tank (mod-playerbots' tank "taunt" action).
  - A mechanic rule may name several unit kinds (`MechanicDef.units`). Her cultists change kind as they change entry (UpdateEntry).

**Tech Stack:** TypeScript, node:test, `tools/golden.ts`, `tools/sim.ts`.

**AzerothCore** (`boss_lady_deathwhisper.cpp`, "l." below):
- **Her engage (l.258–292):**
  - Berserk at 10 min.
  - Death and Decay at 10 s, then every 22–30 s.
  - Shadow Bolt at 2 s, then every 2.1 s.
  - Wave at 5 s, then every 60 s (10N).
  - Empower at 20–30 s, then every 18–25 s.
  - Mana Barrier on.
- **Phase 1 (l.443–446, 239–243):** no melee while the barrier holds, and no chase in phase 1.
- **The barrier (l.1127–1135):** every second (aura 70842, amplitude 1000) her missing health is restored and taken from her mana.
- **The break (`DamageTaken`, l.299–331):** a hit at least her mana breaks it:
  - all threat is reset;
  - she yells and emotes;
  - she chases;
  - the hit is lowered by her mana;
  - the barrier goes and phase 2 begins.
- **Waves (l.570–607):** three cultists at one side's doors; the side alternates, fanatic/adherent/fanatic, then adherent/fanatic/adherent.
- **New adds (l.474–490):** each attacks a random player. DoZoneInCombat puts every player on its threat list. A dead add despawns after 10 s (`TEMPSUMMON_CORPSE_TIMED_DESPAWN`).
- **Empower (l.618–645):** a random Cult Fanatic or Cult Adherent gets one of two effects, half and half:
  - Dark Martyrdom: a 4 s cast that hits for 12000 in 15 yd, then feign death and full health, and a revive 6 s later as Reanimated with its Determination aura;
  - Dark Transformation (fanatic, 2.5 s cast) or Dark Empowerment (adherent, 2 s cast).
- **The Cult Fanatic (l.660–760):**
  - Necrotic Strike at 10–12 s, then every 11–13 s;
  - Shadow Cleave at 14–16 s, then every 9.5–11 s;
  - Vampiric Might at 20–27 s, then every 20–27 s.
- **The Cult Adherent (l.770–890):**
  - Frost Fever at 10–12 s, then every 9–13 s;
  - Deathchill Bolt (or Blast once empowered) at 14–16 s, then every 9–13 s;
  - Curse of Torpor at 14–16 s, then every 9–13 s;
  - Shroud of the Occult at 32–39 s, then every 27–32 s.
- **UpdateEntry (Creature.cpp l.625–631)** keeps the previous health.

**Spell.dbc** (`node tools/spell-dump.ts`):
- **Her spells:**
  - Shadow Bolt 71254: 2 s cast, 7438–9562.
  - Death and Decay 71001: 10 s, 4500 a second within 8 yd.
  - Berserk 26662: +500 % damage.
- **The fanatic's spells:**
  - Necrotic Strike 70659: 70 % weapon damage.
  - Shadow Cleave 70670: 14250–15750 within 8 yd.
  - Vampiric Might 70674: 15 s, +25 % damage.
  - Dark Martyrdom 71236: 4 s cast, 12000 within 15 yd.
  - Dark Transformation 70900: 2.5 s cast, +100 % damage, +50 % size.
- **The adherent's spells:**
  - Frost Fever 67767: 15 s, 1388–1612 every 3 s.
  - Deathchill Bolt 70594: 2 s cast, 6938–8062.
  - Deathchill Blast 70906: 2 s cast, 9250–10750 within 10 yd.
  - Curse of Torpor 71237: 1 s cast, 15 s.
  - Shroud of the Occult 70768: absorbs 50000.
  - Dark Martyrdom 70903: as the fanatic's.
  - Dark Empowerment 70901: 2 s cast.
- **The Determination auras:** Fanatic's 71235 takes −99 % physical, Adherent's 71234 −99 % magic.

**creature_template, creature_classlevelstats, creature_model_info:**

| Unit | Health | Mana | Display | Combat reach | Weapon damage [I] | Run speed |
| --- | --- | --- | --- | --- | --- | --- |
| Lady Deathwhisper 36855 (level 83, class 8) | 11156 × 300 | 9328 × 350 | 30893 | 6 | 165.503 × 69.3 | — |
| Cult Fanatic 37890 (82, class 1) | 13481 × 10 | — | 30967 | 1.5 (default, ObjectMgr.cpp l.1763) | 173.024 × 25.4 | 7 × 1.14286 |
| Cult Adherent 37949 (82, class 8) | 10784 × 10 | — | 30965 | 1.5 | 161.187 × 10.1 | 7 × 1.14286 |
| Deformed Fanatic 38135 | (kept) | — | 22124 | 1.5, × 1.5 by its size | 173.024 × 76.2 | 7 × 0.57143 |
| Empowered Adherent 38136 | (kept) | — | 30965 | 1.5 | 161.187 × 7.5 | 7 × 1.14286 |
| Reanimated Fanatic 38009 | (kept) | — | 30968 | 1.5 | 173.024 × 7.5 | 7 × 1.14286 |
| Reanimated Adherent 38010 | (kept) | — | 30966 | 1.5 | 161.187 × 7.5 | 7 × 1.14286 |

Her values check out against her spawn row: creature guid 201129 has health 3346800 and mana 3264800. Her spawn is (−634.691, 2211.39, 51.9808), facing 0.034907.

**The guides (consensus, recorded in the playbook's `sources`):**
- Warcraft Tavern (Lady Deathwhisper 10) and WoW.com (2010) agree on these points:
  - The raid stands close to her platform.
  - One tank per side waits near the torches and takes that side's adds.
  - Everyone kills the adds, then goes back on her barrier.
  - The reanimated fanatic is nearly immune to physical damage and the reanimated adherent to magic.
  - Move out of Death and Decay and away from Dark Martyrdom.
  - No Dominate Mind in 10N.
- Icy Veins refused the fetch (403).
- Neither guide gives an explicit kill order. The playbook takes the nearest add, by damage school.

**Scope kept out:**
- Phase 2's spells (step 10).
- Heroic (step 11).
- Darnavan (decision 6).
- Her intro (the area trigger's yells).
- Necrotic Strike's heal absorb, Curse of Torpor's cooldown increase, Vampiric Might's self-heal: their auras are applied but the engine has no healing absorb, cooldown or leech model yet [I].

---

### Task 1: Units stand on the room's floor from their spawn

**Files:**
- Modify: `src/engine/scenario.ts`
- Test: `tests/engine-scenario.test.ts` (one test)

- [ ] **Step 1: The test** (append; `buildScenario` and `Playbook` imports may be there already)

```ts
test("in a room with a floor everyone stands on it from the start; in a flat room no one has a height", () => {
  const flat = buildScenario({ playbook: JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook, seed: 1, start: "pull", difficulty: "10n" });
  assert.ok(flat.world.units.every((u) => u.z === undefined));
  const book = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  const { world } = buildScenario({ playbook: book, seed: 1, start: "pull", difficulty: "10n" });
  const her = world.units.find((u) => u.kind === "boss")!;
  assert.ok(Math.abs(her.z! - 51.55) < 0.2, `she stands at ${her.z}`);
  for (const p of world.units.filter((u) => u.kind === "player")) assert.ok(p.z !== undefined && p.z > 45 && p.z < 64, `${p.name} at ${p.z}`);
});
```

It needs Task 5's playbook and Task 4's module. Write it now, and run it after Task 5.

- [ ] **Step 2: The code.** In `buildScenario`, just before `run.nextTick = 0;`:

```ts
  // A room with a floor (RoomDef.ground): everyone stands on it from the start, searched from above.
  const ground = module.room.ground;
  if (ground) for (const unit of inWorld(world)) unit.z = ground(unit.pos.x, unit.pos.y, module.room.probe) ?? module.room.floor;
```

### Task 2: A tank taunts a loose unit of its kill order

**Files:**
- Modify: `src/engine/combat.ts` (`taunt`), `src/engine/bots.ts`, `src/engine/scenario.ts` (TAUNT moves to bots.ts), `src/engine/abilities.ts` (Dark Command uses `taunt`)
- Test: in Task 6's tests (the adds end up on the tanks)

- [ ] **Step 1: `taunt` in `src/engine/combat.ts`**

```ts
/**
 * A taunt (SPELL_AURA_MOD_TAUNT with the attack-me effect): the caster's threat becomes the top of the
 * creature's list plus one and it turns on the caster at once; the aura lasts 3 s.
 */
export function taunt(world: World, caster: Unit, creature: Unit, spell: number): void {
  const top = Math.max(0, ...creature.threat.filter((v) => v !== undefined));
  creature.threat[caster.id] = top + 1;
  creature.target = caster.id;
  emit(world, { e: "target", unit: creature.id, target: caster.id });
  addAura(world, creature, spell, 3000, caster);
}
```

In `src/engine/abilities.ts`, Dark Command's `hit` becomes `(w, c, t) => taunt(w, c, t!, 56222)`. Import `taunt`; drop the now unused imports, as tsc names them.

- [ ] **Step 2: TAUNT moves to `src/engine/bots.ts`**

Export it there and import it in `scenario.ts`:

```ts
/** The class's taunt: Taunt, Hand of Reckoning, Dark Command, Growl (30 yd, 8 s cooldown each). */
export const TAUNT: Record<string, number> = { warrior: 355, paladin: 62124, deathknight: 56222, druid: 6795 };
const TAUNT_RANGE = 30, TAUNT_COOLDOWN = 8000;
```

- [ ] **Step 3: The reflex** in `bots`, right after `if (!fighting) continue;` and the healers' block. That is, in the damage dealers' part, before `let chosen`:

```ts
    // A tank takes a unit of its kill order that attacks someone who is not a tank: its class taunt
    // within 30 yd, every 8 s (mod-playerbots' tank strategy, "taunt"). The boss is not one of them:
    // the main tank holds him from the pull.
    if (bot.role === "tank" && world.time >= ((bot.ai.tauntReady as number | undefined) ?? 0)) {
      const loose = pools.filter(({ rule }) => rule.applies(bot)).flatMap(({ units }) => units)
        .filter((u) => u.alive && u.target !== null && world.units[u.target]?.role !== "tank" && dist(u.pos, bot.pos) <= TAUNT_RANGE + u.combatReach + bot.combatReach)
        .sort((x, y) => dist(x.pos, bot.pos) - dist(y.pos, bot.pos) || x.id - y.id)[0];
      if (loose) {
        const spell = TAUNT[bot.cls ?? ""] ?? 355;
        emit(world, { e: "spell", unit: bot.id, spell, target: loose.id });
        taunt(world, bot, loose, spell);
        bot.ai.tauntReady = world.time + TAUNT_COOLDOWN;
      }
    }
```

Import `taunt` from `./combat.ts`.

- [ ] **Step 4:** `npm run typecheck`, `node --test tests/engine-bots.test.ts`, `node tools/golden.ts`.
Expected: no errors, `all 36 runs identical`. Marrowgar's kill order gives the tanks no rule, so no tank of his taunts.

### Task 3: A mechanic rule names several unit kinds

**Files:**
- Modify: `src/engine/boss.ts` (`MechanicDef.units`), `src/engine/director.ts`, `src/engine/bosses/marrowgar/index.ts`, `src/tactics/Lists.ts`
- Test: the existing far-spike test (`tests/engine-bots.test.ts`) and the golden runs

- [ ] **Step 1:** In `MechanicDef`, replace `unit: string;` with:

```ts
  /** The unit kinds it moves the bot to (a creature that changes entry changes kind). */
  units: readonly string[];
```

Then update the three users of the old field:
- **`director.ts` `mechanics`:** `u.kind === def.unit` becomes `def.units.includes(u.kind)`, and the order's `why.unit` becomes `far.kind`.
- **Marrowgar's module:** `unit: "spike"` becomes `units: ["spike"]`.
- **`Lists.ts`:** `mechanics[rule.kind]?.unit` becomes `mechanics[rule.kind]?.units[0]`.

- [ ] **Step 2:** `npm run typecheck`, `node --test tests/engine-bots.test.ts`, `node tools/golden.ts`. Expected: no errors, all pass, identical.

### Task 4: Her module

**Files:**
- Create: `src/engine/bosses/deathwhisper/texts.json` (`node tools/boss-texts.ts deathwhisper 36855 37890 37949 38135 38136 38009 38010 38222`; the database container must run)
- Create: `src/engine/bosses/deathwhisper/script.ts`, `src/engine/bosses/deathwhisper/index.ts`
- Modify: `src/engine/bosses/index.ts` (register her)

- [ ] **Step 1: The texts.** Run the export above into `src/engine/bosses/deathwhisper/texts.json`. She speaks in groups 7 (aggro), 8 (phase 2), 9 (emote), 11, 12, 13, 14 (kill, two variants), 15 and 16.

- [ ] **Step 2: `script.ts`**

```ts
// Lady Deathwhisper, ported from AzerothCore's script
// (.pb-build/src/server/scripts/Northrend/IcecrownCitadel/boss_lady_deathwhisper.cpp, "l." below) with
// the spell data from Spell.dbc (tools/spell-dump.ts). Phase 1 (spec step 9) and the barrier's break;
// phase 2's spells come with step 10, heroic with step 11; Darnavan is left out (decision 6).
// Figures marked [I] are inferred and wait for calibration (AzerothCore runs, Rising Gods logs).

import { addUnit, despawn, emit, inWorld, type System } from "../../world.ts";
import type { Role, Unit, World } from "../../types.ts";
import { isHeroic } from "../../types.ts";
import { schedule, cancel, due, type Timer } from "../../timers.ts";
import { next, pick, range } from "../../rng.ts";
import { dist, type Vec } from "../../geometry.ts";
import { addAura, addThreat, aggroRange, dealDamage, hasAura, physicalTaken, removeAura, victim } from "../../combat.ts";
import { stopMoving } from "../../movement.ts";
import { endCast, melee, startCast, updateVictim } from "../../creature.ts";
import { ground } from "./ground.ts";

export const DEATHWHISPER = {
  entry: 36855,
  level: 83,
  /** creature_model_info 30893 CombatReach 6 × creature_template_model scale 1. */
  combatReach: 6,
  /** creature_classlevelstats level 83 class 8 basehp2 11156 × HealthModifier 300 (creature 201129: 3346800). */
  health: 11156 * 300,
  /** basemana 9328 × ManaModifier 350 (creature 201129: 3264800): the Mana Barrier's store. */
  mana: 9328 * 350,
  /** 7 yd/s × creature_template speed_run 1.14286. */
  runSpeed: 7 * 1.14286,
  /** creature_template BaseAttackTime. */
  attackTime: 2000,
  /** [I] damage_exp2 165.503 × DamageModifier 69.3, one swing's weapon damage before armour. */
  weaponDamage: 165.503 * 69.3,
  /** Her spawn (acore_world.creature guid 201129). */
  home: { x: -634.691, y: 2211.39 } as Vec,
  z: 51.9808,
  facing: 0.034907,
  spells: {
    manaBarrier: 70842,         // every second: her missing health back, taken from her mana (l.1127–1135)
    shadowBolt: 71254,          // 2 s cast, 7438–9562 on a random target
    deathAndDecay: 71001,       // 10 s, 4500 a second within 8 yd
    berserk: 26662,             // +500 % damage, 5 min
    darkMartyrdomT: 70897,      // her Empower Cultist casts (l.637–643)
    darkTransformationT: 70895,
    darkEmpowermentT: 70896,
    teleportVisual: 52096,      // a wave add's arrival (l.612)
    necroticStrike: 70659,      // 70 % weapon damage (its healing absorb [I] not modelled)
    shadowCleave: 70670,        // 14250–15750 within 8 yd
    vampiricMight: 70674,       // 15 s, +25 % damage (its self-heal [I] not modelled)
    darkMartyrdomFanatic: 71236,  // 4 s cast, 12000 within 15 yd, then the reanimation
    fanaticsDetermination: 71235, // −99 % physical damage taken
    darkTransformation: 70900,    // 2.5 s cast, +100 % damage, +50 % size
    frostFever: 67767,          // 15 s, 1388–1612 every 3 s
    deathchillBolt: 70594,      // 2 s cast, 6938–8062
    deathchillBlast: 70906,     // 2 s cast, 9250–10750 within 10 yd (empowered)
    curseOfTorpor: 71237,       // 1 s cast, 15 s (its cooldown increase [I] not modelled)
    shroud: 70768,              // absorbs 50000
    darkMartyrdomAdherent: 70903,
    adherentsDetermination: 71234, // −99 % magic damage taken
    darkEmpowerment: 70901,     // 2 s cast
  },
  /** creature_text groups (texts.json). */
  texts: { aggro: 7, phase2: 8, emotePhase2: 9, darkEmpowerment: 11, darkTransformation: 12, animateDead: 13, kill: 14, berserk: 15, death: 16 },
  /** SummonPositions (l.200–208): the left doors, the right doors, the landing. */
  doors: [
    { x: -578.7066, y: 2154.167, z: 51.01529, facing: 1.692969 },
    { x: -598.9028, y: 2155.005, z: 51.0153, facing: 1.692969 },
    { x: -619.2864, y: 2154.46, z: 51.0153, facing: 1.692969 },
    { x: -578.6996, y: 2269.856, z: 51.01529, facing: 4.590216 },
    { x: -598.9688, y: 2269.264, z: 51.01529, facing: 4.590216 },
    { x: -619.4323, y: 2268.523, z: 51.0153, facing: 4.590216 },
    { x: -524.248, y: 2211.92, z: 62.9096, facing: 3.141592 },
  ],
} as const;

const S = DEATHWHISPER.spells;

// Her events (EventTypes, l.118–160), in AzerothCore's numbering.
export const EVENT_BERSERK = 7, EVENT_DEATH_AND_DECAY = 8, EVENT_SHADOW_BOLT = 10, EVENT_SUMMON_WAVE_P1 = 11, EVENT_EMPOWER_CULTIST = 12;
const EVENT_CULTIST_DARK_MARTYRDOM = 18, EVENT_DARK_MARTYRDOM_REVIVE = 19,
  EVENT_NECROTIC_STRIKE = 20, EVENT_SHADOW_CLEAVE = 21, EVENT_VAMPIRIC_MIGHT = 22,
  EVENT_FROST_FEVER = 23, EVENT_DEATHCHILL = 24, EVENT_CURSE_OF_TORPOR = 25, EVENT_SHROUD = 26;

/** A cultist's kinds as it changes entry (UpdateEntry), the fallen ones while it feigns death. */
export const FANATICS = ["fanatic", "deformedFanatic", "reanimatedFanatic"] as const;
export const ADHERENTS = ["adherent", "empoweredAdherent", "reanimatedAdherent"] as const;
const FALLEN = { fanatic: "fallenFanatic", adherent: "fallenAdherent" } as const;
const CULTISTS: readonly string[] = [...FANATICS, ...ADHERENTS, FALLEN.fanatic, FALLEN.adherent];

/** Each kind's creature figures: name (enGB, the stream's), health, weapon damage [I] and run speed. */
const CULTIST: Record<string, { name: string; health: number; weapon: number; speed: number }> = {
  fanatic: { name: "Cult Fanatic", health: 13481 * 10, weapon: 173.024 * 25.4, speed: 7 * 1.14286 },
  deformedFanatic: { name: "Deformed Fanatic", health: 13481 * 10, weapon: 173.024 * 76.2, speed: 7 * 0.57143 },
  reanimatedFanatic: { name: "Reanimated Fanatic", health: 13481 * 10, weapon: 173.024 * 7.5, speed: 7 * 1.14286 },
  adherent: { name: "Cult Adherent", health: 10784 * 10, weapon: 161.187 * 10.1, speed: 7 * 1.14286 },
  empoweredAdherent: { name: "Empowered Adherent", health: 10784 * 10, weapon: 161.187 * 7.5, speed: 7 * 1.14286 },
  reanimatedAdherent: { name: "Reanimated Adherent", health: 10784 * 10, weapon: 161.187 * 7.5, speed: 7 * 1.14286 },
};

/** Her AI's state in unit.ai. */
interface HerState {
  script: "deathwhisper";
  engaged: boolean;
  timers: Timer[];
  phase: 1 | 2;
  waves: number;
  /** The barrier's next tick (its 1 s period). */
  barrierAt: number;
  /** Death and Decay on the ground: where, until when, its next tick. */
  dnd: { id: number; x: number; y: number; until: number; next: number }[];
  dndCount: number;
  saidDeath?: boolean;
}

/** A cultist's AI state. */
interface CultistState {
  script: "cultist";
  timers: Timer[];
  passive: boolean;
  /** Shroud of the Occult's absorb left. */
  shroud: number;
  /** Frost Fever on its targets: who, the next tick, the end. */
  dots: { target: number; next: number; until: number }[];
  /** When it died (it despawns 10 s later). */
  diedAt?: number;
}

const her = (boss: Unit): HerState => boss.ai as unknown as HerState;
const cultist = (unit: Unit): CultistState => unit.ai as unknown as CultistState;
const players = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "player" && u.alive);
const floor = (x: number, y: number, z: number): number => ground(x, y, z) ?? z;

export function spawnDeathwhisper(world: World, at: Vec = DEATHWHISPER.home, facing: number = DEATHWHISPER.facing): Unit {
  return addUnit(world, {
    kind: "boss", name: "Lady Deathwhisper", level: DEATHWHISPER.level, pos: at, z: floor(at.x, at.y, DEATHWHISPER.z), facing,
    combatReach: DEATHWHISPER.combatReach, runSpeed: DEATHWHISPER.runSpeed, maxHp: DEATHWHISPER.health,
    power: DEATHWHISPER.mana, maxPower: DEATHWHISPER.mana,
    ai: { script: "deathwhisper", engaged: false, timers: [], phase: 1, waves: 0, barrierAt: 0, dnd: [], dndCount: 0 },
  });
}

/** JustEngagedWith (l.258–292). */
export function engage(world: World, boss: Unit, by: Unit): void {
  const ai = her(boss);
  if (ai.engaged) return;
  ai.engaged = true;
  world.combatStart = world.time;
  addThreat(boss, by, 1);
  for (const p of players(world)) addThreat(boss, p, 0); // DoZoneInCombat
  const t = world.time, rng = world.rng;
  schedule(ai.timers, rng, t, EVENT_BERSERK, 600000);
  schedule(ai.timers, rng, t, EVENT_DEATH_AND_DECAY, 10000);
  schedule(ai.timers, rng, t, EVENT_SHADOW_BOLT, 2000);
  schedule(ai.timers, rng, t, EVENT_SUMMON_WAVE_P1, 5000);
  schedule(ai.timers, rng, t, EVENT_EMPOWER_CULTIST, 20000, 30000);
  emit(world, { e: "combat", on: true });
  emit(world, { e: "say", unit: boss.id, text: DEATHWHISPER.texts.aggro });
  addAura(world, boss, S.manaBarrier, Infinity, boss);
  ai.barrierAt = t + 1000;
}

/** A random unit of her threat list (SelectTarget(Random)): any living player on it. */
function randomTarget(world: World, boss: Unit): Unit | null {
  const listed = players(world).filter((p) => boss.threat[p.id] !== undefined);
  return listed.length ? pick(world.rng, listed) : null;
}

/** Her damage, five times more under Berserk (+500 %). */
const hers = (boss: Unit, amount: number): number => amount * (hasAura(boss, S.berserk) ? 6 : 1);

/** One cultist at a door (Summon, l.608–616): it attacks a random player and the whole raid is on its list. */
function summon(world: World, boss: Unit, kind: "fanatic" | "adherent", at: (typeof DEATHWHISPER.doors)[number]): void {
  const figures = CULTIST[kind]!;
  const unit = addUnit(world, {
    kind, name: figures.name, level: 82, pos: { x: at.x, y: at.y }, z: floor(at.x, at.y, at.z), facing: at.facing,
    combatReach: 1.5, runSpeed: figures.speed, maxHp: figures.health,
    ai: { script: "cultist", timers: [], passive: false, shroud: 0, dots: [] },
  });
  emit(world, { e: "spell", unit: unit.id, spell: S.teleportVisual, target: null });
  resetCultist(world, unit);
  // JustSummoned (l.488–491): AttackStart on a random player; JustEngagedWith: DoZoneInCombat. [I] The
  // first target a point of threat, so the list's ties do not pick someone else.
  for (const p of players(world)) addThreat(unit, p, 0);
  const first = randomTarget(world, boss);
  if (first) addThreat(unit, first, 1);
}

/** SummonWaveP1 (l.570–592), 10-player: three at one side's doors, the side alternating. */
function summonWave(world: World, boss: Unit): void {
  const ai = her(boss);
  const index = ai.waves & 1, other = index ^ 1;
  const entries = ["fanatic", "adherent"] as const;
  summon(world, boss, entries[index]!, DEATHWHISPER.doors[index * 3]!);
  summon(world, boss, entries[other]!, DEATHWHISPER.doors[index * 3 + 1]!);
  summon(world, boss, entries[index]!, DEATHWHISPER.doors[index * 3 + 2]!);
  ai.waves++;
}

/** EmpowerCultist (l.618–645): a random Cult Fanatic or Cult Adherent, martyred or transformed. */
function empowerCultist(world: World, boss: Unit): void {
  const candidates = inWorld(world).filter((u) => u.alive && (u.kind === "fanatic" || u.kind === "adherent"));
  if (!candidates.length) return;
  const unit = pick(world.rng, candidates);
  const ai = cultist(unit);
  if (next(world.rng) < 0.5) {
    // Dark Martyrdom: passive, it stops and casts its own (SpellHit, l.687–697).
    emit(world, { e: "spell", unit: boss.id, spell: S.darkMartyrdomT, target: unit.id });
    ai.passive = true;
    stopMoving(world, unit);
    unit.cast = null;
    startCast(world, unit, unit.kind === "fanatic" ? S.darkMartyrdomFanatic : S.darkMartyrdomAdherent, 4000, null);
  } else {
    const fanatic = unit.kind === "fanatic";
    emit(world, { e: "spell", unit: boss.id, spell: fanatic ? S.darkTransformationT : S.darkEmpowermentT, target: unit.id });
    emit(world, { e: "say", unit: boss.id, text: fanatic ? DEATHWHISPER.texts.darkTransformation : DEATHWHISPER.texts.darkEmpowerment });
    unit.cast = null;
    stopMoving(world, unit);
    startCast(world, unit, fanatic ? S.darkTransformation : S.darkEmpowerment, fanatic ? 2500 : 2000, null);
  }
}

/** The barrier breaks (DamageTaken, l.299–331): threat reset, her yell and emote, phase 2, she chases. */
function breakBarrier(world: World, boss: Unit): void {
  const ai = her(boss);
  for (let id = 0; id < boss.threat.length; id++) if (boss.threat[id] !== undefined) boss.threat[id] = 0;
  emit(world, { e: "say", unit: boss.id, text: DEATHWHISPER.texts.phase2 });
  emit(world, { e: "say", unit: boss.id, text: DEATHWHISPER.texts.emotePhase2 });
  boss.power = 0;
  removeAura(world, boss, S.manaBarrier);
  ai.phase = 2;
  // Her phase-1 events end with the phase (EventMap drops events of another phase when they come due).
  for (const id of [EVENT_SHADOW_BOLT, EVENT_SUMMON_WAVE_P1, EVENT_EMPOWER_CULTIST]) cancel(ai.timers, id);
}

function execute(world: World, boss: Unit, event: number): void {
  const ai = her(boss), t = world.time, rng = world.rng;
  switch (event) {
    case EVENT_BERSERK: // l.367–370
      addAura(world, boss, S.berserk, 300000, boss);
      emit(world, { e: "say", unit: boss.id, text: DEATHWHISPER.texts.berserk });
      break;
    case EVENT_DEATH_AND_DECAY: { // l.371–375: on a random target, instant (Spell.dbc cast time 0)
      const target = randomTarget(world, boss);
      if (target) {
        emit(world, { e: "spell", unit: boss.id, spell: S.deathAndDecay, target: target.id });
        ai.dnd.push({ id: ai.dndCount++, x: target.pos.x, y: target.pos.y, until: t + 10000, next: t + 1000 });
      }
      schedule(ai.timers, rng, t, EVENT_DEATH_AND_DECAY, 22000, 30000);
      break;
    }
    case EVENT_SHADOW_BOLT: { // l.420–424
      const target = randomTarget(world, boss);
      if (target) startCast(world, boss, S.shadowBolt, 2000, target.id);
      schedule(ai.timers, rng, t, EVENT_SHADOW_BOLT, 2100);
      break;
    }
    case EVENT_SUMMON_WAVE_P1: // l.425–428
      summonWave(world, boss);
      schedule(ai.timers, rng, t, EVENT_SUMMON_WAVE_P1, isHeroic(world) ? 45000 : 60000);
      break;
    case EVENT_EMPOWER_CULTIST: // l.429–432
      empowerCultist(world, boss);
      schedule(ai.timers, rng, t, EVENT_EMPOWER_CULTIST, 18000, 25000);
      break;
  }
}

/** Her AI (UpdateAI, l.333–452), the barrier's ticks (l.1127–1135) and Death and Decay on the ground. */
export const deathwhisperAI: System = (world) => {
  for (const boss of inWorld(world)) {
    if (boss.kind !== "boss" || boss.ai.script !== "deathwhisper") continue;
    const ai = her(boss);
    if (!boss.alive) {
      if (!ai.saidDeath) { ai.saidDeath = true; emit(world, { e: "say", unit: boss.id, text: DEATHWHISPER.texts.death }); }
      continue;
    }
    if (!ai.engaged) {
      // Before the pull: idle through a training countdown; then engaged by whoever hurts or taunts her
      // first, or comes within her aggro range (Creature::GetAggroRange, centre to centre).
      if (!world.run || world.run.counting) continue;
      const attacker = victim(world, boss);
      const near = players(world).find((p) => dist(p.pos, boss.pos) <= aggroRange(boss, p));
      const by = attacker !== null ? world.units[attacker]! : near;
      if (!by) continue;
      engage(world, boss, by);
    }
    // The Mana Barrier's tick: her missing health back, at the cost of as much mana.
    if (hasAura(boss, S.manaBarrier) && world.time >= ai.barrierAt) {
      ai.barrierAt += 1000;
      const missing = boss.maxHp - boss.hp;
      boss.hp = boss.maxHp;
      boss.power = Math.max(0, (boss.power ?? 0) - missing);
    }
    // UpdateVictim: her threat list's top. While the barrier holds she neither chases nor swings
    // (AttackStart l.239–243, l.443–446); [I] she shows no victim then, so no damage dealer waits on a
    // tank's threat on her.
    const victimId = updateVictim(world, boss, ai.phase === 1);
    if (victimId === null && ai.phase === 2) continue;
    const done = endCast(world, boss);
    if (done?.spell === S.shadowBolt && done.target !== null) {
      const target = world.units[done.target]!;
      if (target.alive) dealDamage(world, boss, target, S.shadowBolt, hers(boss, range(world.rng, 7438, 9562)));
    }
    if (!boss.cast) {
      const event = due(ai.timers, world.time);
      if (event !== null) execute(world, boss, event);
    }
    if (boss.cast || ai.phase === 1 || victimId === null) continue;
    const target = world.units[victimId]!;
    if (melee(world, boss, target, DEATHWHISPER.attackTime)) dealDamage(world, boss, target, 0, hers(boss, DEATHWHISPER.weaponDamage) * physicalTaken(target));
  }
};

/** Death and Decay's ticks: 4500 a second to every player within 8 yd, for 10 s. */
export const deathwhisperGround: System = (world) => {
  for (const boss of inWorld(world)) {
    if (boss.kind !== "boss" || boss.ai.script !== "deathwhisper") continue;
    const ai = her(boss);
    for (const d of ai.dnd) {
      if (world.time < d.next || d.next > d.until) continue;
      d.next += 1000;
      for (const p of players(world)) if (dist(p.pos, d) <= 8) dealDamage(world, boss, p, S.deathAndDecay, hers(boss, 4500));
    }
    ai.dnd = ai.dnd.filter((d) => d.until > world.time);
  }
};

/** A cultist's Reset (l.668–675, 778–786): its spell timers from now. */
function resetCultist(world: World, unit: Unit): void {
  const ai = cultist(unit), t = world.time, rng = world.rng;
  ai.timers = [];
  if ((FANATICS as readonly string[]).includes(unit.kind) || unit.kind === FALLEN.fanatic) {
    schedule(ai.timers, rng, t, EVENT_NECROTIC_STRIKE, 10000, 12000);
    schedule(ai.timers, rng, t, EVENT_SHADOW_CLEAVE, 14000, 16000);
    schedule(ai.timers, rng, t, EVENT_VAMPIRIC_MIGHT, 20000, 27000);
  } else {
    schedule(ai.timers, rng, t, EVENT_FROST_FEVER, 10000, 12000);
    schedule(ai.timers, rng, t, EVENT_DEATHCHILL, 14000, 16000);
    schedule(ai.timers, rng, t, EVENT_CURSE_OF_TORPOR, 14000, 16000);
    schedule(ai.timers, rng, t, EVENT_SHROUD, 32000, 39000);
  }
}

/** UpdateEntry: the unit becomes another kind, keeping its health (Creature.cpp l.625–631). */
function becomes(world: World, unit: Unit, kind: string): void {
  const figures = CULTIST[kind];
  unit.kind = kind;
  if (figures) { unit.name = figures.name; unit.runSpeed = figures.speed; unit.maxHp = figures.health; unit.hp = Math.min(unit.hp, unit.maxHp); }
  emit(world, { e: "spawn", unit: unit.id, name: unit.name, kind, pos: { ...unit.pos }, ...(unit.z !== undefined ? { z: unit.z } : {}), hp: unit.hp });
}

/** A cultist's cast that went off: its effect. */
function finishCultistCast(world: World, unit: Unit, spell: number, target: number | null): void {
  const ai = cultist(unit), t = world.time;
  const victimUnit = target === null ? null : world.units[target]!;
  if (spell === S.darkMartyrdomFanatic || spell === S.darkMartyrdomAdherent) {
    // The explosion (12000 within 15 yd), then its feign death 5 ms later (l.698–700, 742–752).
    for (const p of players(world)) if (dist(p.pos, unit.pos) <= 15) dealDamage(world, unit, p, spell, 12000);
    schedule(ai.timers, world.rng, t, EVENT_CULTIST_DARK_MARTYRDOM, 5);
  } else if (spell === S.darkTransformation) {
    addAura(world, unit, S.darkTransformation, Infinity, unit);
    becomes(world, unit, "deformedFanatic");
    unit.combatReach = 1.5 * 1.5; // +50 % size (aura 61)
    ai.passive = false;
  } else if (spell === S.darkEmpowerment) {
    addAura(world, unit, S.darkEmpowerment, Infinity, unit);
    becomes(world, unit, "empoweredAdherent");
    ai.passive = false;
  } else if (spell === S.deathchillBolt && victimUnit?.alive) {
    dealDamage(world, unit, victimUnit, spell, range(world.rng, 6938, 8062));
  } else if (spell === S.deathchillBlast && victimUnit) {
    const amount = range(world.rng, 9250, 10750);
    for (const p of players(world)) if (dist(p.pos, victimUnit.pos) <= 10) dealDamage(world, unit, p, spell, amount);
  } else if (spell === S.curseOfTorpor && victimUnit?.alive) {
    addAura(world, victimUnit, S.curseOfTorpor, 15000, unit);
  }
}

function executeCultist(world: World, unit: Unit, event: number, target: Unit | null): void {
  const ai = cultist(unit), t = world.time, rng = world.rng;
  const empowered = unit.kind === "empoweredAdherent";
  switch (event) {
    case EVENT_NECROTIC_STRIKE: // l.715–718: 70 % weapon damage
      if (target) { emit(world, { e: "spell", unit: unit.id, spell: S.necroticStrike, target: target.id }); dealDamage(world, unit, target, S.necroticStrike, swingOf(unit) * 0.7 * physicalTaken(target)); addAura(world, target, S.necroticStrike, 20000, unit); }
      schedule(ai.timers, rng, t, EVENT_NECROTIC_STRIKE, 11000, 13000);
      break;
    case EVENT_SHADOW_CLEAVE: // l.719–722: its victim and everyone within 8 yd of it [I: around the victim]
      if (target) {
        emit(world, { e: "spell", unit: unit.id, spell: S.shadowCleave, target: target.id });
        const amount = range(rng, 14250, 15750);
        for (const p of players(world)) if (dist(p.pos, target.pos) <= 8) dealDamage(world, unit, p, S.shadowCleave, amount);
      }
      schedule(ai.timers, rng, t, EVENT_SHADOW_CLEAVE, 9500, 11000);
      break;
    case EVENT_VAMPIRIC_MIGHT: // l.723–726
      emit(world, { e: "spell", unit: unit.id, spell: S.vampiricMight, target: unit.id });
      addAura(world, unit, S.vampiricMight, 15000, unit);
      schedule(ai.timers, rng, t, EVENT_VAMPIRIC_MIGHT, 20000, 27000);
      break;
    case EVENT_FROST_FEVER: // l.830–833
      if (target) {
        emit(world, { e: "spell", unit: unit.id, spell: S.frostFever, target: target.id });
        addAura(world, target, S.frostFever, 15000, unit);
        ai.dots = ai.dots.filter((d) => d.target !== target.id);
        ai.dots.push({ target: target.id, next: t + 3000, until: t + 15000 });
      }
      schedule(ai.timers, rng, t, EVENT_FROST_FEVER, 9000, 13000);
      break;
    case EVENT_DEATHCHILL: // l.834–840
      if (target) { stopMoving(world, unit); startCast(world, unit, empowered ? S.deathchillBlast : S.deathchillBolt, 2000, target.id); }
      schedule(ai.timers, rng, t, EVENT_DEATHCHILL, 9000, 13000);
      break;
    case EVENT_CURSE_OF_TORPOR: { // l.841–845: a random player of its list
      const listed = players(world).filter((p) => unit.threat[p.id] !== undefined);
      if (listed.length) { stopMoving(world, unit); startCast(world, unit, S.curseOfTorpor, 1000, pick(rng, listed).id); }
      schedule(ai.timers, rng, t, EVENT_CURSE_OF_TORPOR, 9000, 13000);
      break;
    }
    case EVENT_SHROUD: // l.846–849
      emit(world, { e: "spell", unit: unit.id, spell: S.shroud, target: unit.id });
      addAura(world, unit, S.shroud, Infinity, unit);
      ai.shroud = 50000;
      schedule(ai.timers, rng, t, EVENT_SHROUD, 27000, 32000);
      break;
    case EVENT_CULTIST_DARK_MARTYRDOM: { // l.742–752: feign death, full health, debuffs gone, Reset, revive in 6 s
      becomes(world, unit, unit.kind === "fanatic" || unit.kind === "deformedFanatic" ? FALLEN.fanatic : FALLEN.adherent);
      unit.hp = unit.maxHp;
      for (const aura of [...unit.auras]) removeAura(world, unit, aura.spell);
      resetCultist(world, unit);
      schedule(ai.timers, rng, t, EVENT_DARK_MARTYRDOM_REVIVE, 6000);
      break;
    }
    case EVENT_DARK_MARTYRDOM_REVIVE: { // l.728–741: Reanimated, aggressive, its Determination; she yells
      const fanatic = unit.kind === FALLEN.fanatic;
      becomes(world, unit, fanatic ? "reanimatedFanatic" : "reanimatedAdherent");
      unit.hp = unit.maxHp;
      ai.passive = false;
      for (const p of players(world)) if (unit.threat[p.id] === undefined) addThreat(unit, p, 0); // DoZoneInCombat
      addAura(world, unit, fanatic ? S.fanaticsDetermination : S.adherentsDetermination, Infinity, unit);
      const boss = inWorld(world).find((u) => u.kind === "boss");
      if (boss) emit(world, { e: "say", unit: boss.id, text: DEATHWHISPER.texts.animateDead });
      break;
    }
  }
}

/** A cultist's melee swing [I]: its kind's weapon damage, Vampiric Might +25 %, Dark Transformation +100 %. */
const swingOf = (unit: Unit): number =>
  (CULTIST[unit.kind]?.weapon ?? 0) * (hasAura(unit, S.vampiricMight) ? 1.25 : 1) * (hasAura(unit, S.darkTransformation) ? 2 : 1);

/** The cultists' AI (npc_cult_fanatic, npc_cult_adherent UpdateAI), Frost Fever's ticks and their despawn. */
export const cultistsAI: System = (world) => {
  for (const unit of inWorld(world)) {
    if (!CULTISTS.includes(unit.kind)) continue;
    const ai = cultist(unit);
    if (!unit.alive) {
      // TEMPSUMMON_CORPSE_TIMED_DESPAWN 10000 (l.610).
      ai.diedAt ??= world.time;
      if (world.time >= ai.diedAt + 10000) despawn(world, unit);
      continue;
    }
    for (const d of ai.dots) {
      if (world.time < d.next || d.next > d.until) continue;
      d.next += 3000;
      const target = world.units[d.target]!;
      if (target.alive) dealDamage(world, unit, target, S.frostFever, range(world.rng, 1388, 1612));
    }
    ai.dots = ai.dots.filter((d) => d.until > world.time);
    const fallen = unit.kind === FALLEN.fanatic || unit.kind === FALLEN.adherent;
    const victimId = updateVictim(world, unit, ai.passive || fallen);
    const done = endCast(world, unit);
    if (done) finishCultistCast(world, unit, done.spell, done.target);
    if (!unit.cast) {
      const event = due(ai.timers, world.time);
      if (event !== null) executeCultist(world, unit, event, victimId === null ? null : world.units[victimId]!);
    }
    if (unit.cast || ai.passive || fallen || victimId === null) continue;
    const target = world.units[victimId]!;
    if (melee(world, unit, target, 2000)) dealDamage(world, unit, target, 0, swingOf(unit) * physicalTaken(target));
  }
};

/** decision 7: a bot's damage school by its role [I]: tanks, melee and hunters physical, the ranged magic. */
const physical = (role: Role | undefined): boolean => role === "tank" || role === "melee" || role === "hunter";

/**
 * Her DamageTaken (l.299–331) and her cultists' auras: the barrier breaks when a hit is at least her
 * mana (the hit is lowered by it); the Determination auras take −99 % of one school (71235 physical,
 * 71234 magic); Shroud of the Occult absorbs up to 50000.
 */
export function damageTaken(world: World, source: Unit, unit: Unit, amount: number): number {
  if (unit.kind === "boss" && unit.ai.script === "deathwhisper") {
    if (her(unit).phase === 1 && hasAura(unit, S.manaBarrier) && amount >= (unit.power ?? 0)) {
      const mana = unit.power ?? 0;
      breakBarrier(world, unit);
      return amount - mana;
    }
    return amount;
  }
  if (!CULTISTS.includes(unit.kind)) return amount;
  if (source.kind === "player") {
    if (hasAura(unit, S.fanaticsDetermination) && physical(source.role)) amount *= 0.01;
    if (hasAura(unit, S.adherentsDetermination) && !physical(source.role)) amount *= 0.01;
  }
  const ai = cultist(unit);
  if (ai.shroud > 0) {
    const absorbed = Math.min(ai.shroud, amount);
    ai.shroud -= absorbed;
    amount -= absorbed;
    if (ai.shroud <= 0) removeAura(world, unit, S.shroud);
  }
  return amount;
}

/** Her Death and Decay on the ground, and a cultist's Dark Martyrdom while it is cast (15 yd), as zones. */
export function burning(world: World): { id: number; pos: Vec; radius: number; spell: number }[] {
  const out: { id: number; pos: Vec; radius: number; spell: number }[] = [];
  for (const unit of inWorld(world)) {
    if (unit.kind === "boss" && unit.ai.script === "deathwhisper")
      for (const d of her(unit).dnd) out.push({ id: 100000 + d.id, pos: { x: d.x, y: d.y }, radius: 8, spell: S.deathAndDecay });
    else if (unit.alive && unit.cast && (unit.cast.spell === S.darkMartyrdomFanatic || unit.cast.spell === S.darkMartyrdomAdherent))
      out.push({ id: unit.id, pos: unit.pos, radius: 15, spell: unit.cast.spell });
  }
  return out;
}
```

- [ ] **Step 3: `index.ts`**

```ts
// Lady Deathwhisper's boss module: what the engine reads about her. Her fight itself is script.ts.
// The triggers: her Mana Barrier holds; a wave within the phase's lead; a cultist stands (any kind it
// becomes); the barrier broke. The reflexes: Death and Decay (8 yd) and a Dark Martyrdom being cast
// (15 yd) are burning ground; the bodies kill the cultists before her, each by the school that hurts it.

import type { BossModule, Mark, Zone } from "../../boss.ts";
import type { World } from "../../types.ts";
import { eventsOf } from "../../stream.ts";
import texts from "./texts.json" with { type: "json" };
import { ground } from "./ground.ts";
import { ADHERENTS, DEATHWHISPER, EVENT_SUMMON_WAVE_P1, FANATICS, burning, cultistsAI, damageTaken, deathwhisperAI, deathwhisperGround, engage, spawnDeathwhisper } from "./script.ts";

const S = DEATHWHISPER.spells;
const zones = (world: World): Zone[] => burning(world).map((z) => ({ ...z, facing: 0 }));
const marks = (world: World): Mark[] => zones(world).map((z): Mark => ({ kind: "zone", id: z.id, x: z.pos.x, y: z.pos.y, radius: z.radius, spell: z.spell }));
/** The fight's zero (her engage), ms of the run. */
const zero = (world: World) => eventsOf(world.events, "combat").find((e) => e.on)?.t ?? 0;
const CULTIST_KINDS: readonly string[] = [...FANATICS, ...ADHERENTS];
const players = (world: World) => new Set(world.units.filter((u) => u.kind === "player").map((u) => u.id));

export const deathwhisper: BossModule = {
  id: "deathwhisper",
  room: {
    map: 631,
    facing: DEATHWHISPER.facing,
    // The Oratory's east door, on the landing above the stairs (where the way from Marrowgar's hall comes in).
    entrance: { x: -512, y: 2211.9 },
    floor: 51.6,
    probe: 64,
    cut: { top: 12, view: 20 },
    lines: [],
    castBarHeight: 4,
    loadingScreen: "Interface\\Glues\\LoadingScreens\\LoadScreenIcecrownCitadel",
    ground,
  },
  // Her Berserk at 10 min (l.284): a fight still going then ends within a minute; the pull adds its countdown.
  cap: 700,
  show: {
    casts: [S.shadowBolt, S.darkMartyrdomFanatic, S.darkMartyrdomAdherent, S.darkTransformation, S.darkEmpowerment, S.deathchillBolt, S.deathchillBlast, S.curseOfTorpor],
    swings: [],
    hud: [S.manaBarrier, S.shadowBolt, S.deathAndDecay, S.berserk, S.darkMartyrdomFanatic, S.darkMartyrdomAdherent],
    timeline: [{ spell: S.deathAndDecay, mark: "icon", icon: "dnd" }],
    icons: {
      dnd: S.deathAndDecay,
      fanatic: S.necroticStrike, deformedFanatic: S.darkTransformation, reanimatedFanatic: S.fanaticsDetermination,
      adherent: S.deathchillBolt, empoweredAdherent: S.darkEmpowerment, reanimatedAdherent: S.adherentsDetermination,
      fallenFanatic: S.darkMartyrdomFanatic, fallenAdherent: S.darkMartyrdomAdherent,
    },
    zones: [S.deathAndDecay, S.darkMartyrdomFanatic, S.darkMartyrdomAdherent],
  },
  checks: [
    {
      id: "barrier", show: "seconds", only: { start: "pull" },
      label: { enGB: "{spell:70842}: broken after the pull", deDE: "{spell:70842}: gebrochen nach dem Pull" },
      measure: (world) => {
        const off = eventsOf(world.events, "aura").find((e) => e.spell === S.manaBarrier && !e.on);
        return off ? off.t - zero(world) : null;
      },
    },
    {
      id: "cultistsKilled", show: "count", batch: "sum",
      label: { enGB: "Cultists killed", deDE: "Kultisten getötet" },
      measure: (world) => eventsOf(world.events, "death").filter((e) => CULTIST_KINDS.includes(world.units[e.unit]!.kind)).length,
    },
    {
      id: "dndHits", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:71001}: hits", deDE: "{spell:71001}: Treffer" },
      measure: (world) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => e.spell === S.deathAndDecay && p.has(e.unit)).length; },
    },
    {
      id: "martyrdomHits", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:71236}: hits", deDE: "{spell:71236}: Treffer" },
      measure: (world) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => (e.spell === S.darkMartyrdomFanatic || e.spell === S.darkMartyrdomAdherent) && p.has(e.unit)).length; },
    },
  ],
  texts: { names: texts.names, yells: texts.texts },
  spells: DEATHWHISPER.spells,
  // creature_template entries and creature_template_model displays; a fallen cultist (feigning death
  // after Dark Martyrdom, UNIT_FLAG_NOT_SELECTABLE) is not fought.
  units: {
    boss: { entry: 36855, display: 30893, attackable: true, staysDead: true },
    fanatic: { entry: 37890, display: 30967, attackable: true, staysDead: false },
    deformedFanatic: { entry: 38135, display: 22124, attackable: true, staysDead: false },
    reanimatedFanatic: { entry: 38009, display: 30968, attackable: true, staysDead: false },
    adherent: { entry: 37949, display: 30965, attackable: true, staysDead: false },
    empoweredAdherent: { entry: 38136, display: 30965, attackable: true, staysDead: false },
    reanimatedAdherent: { entry: 38010, display: 30966, attackable: true, staysDead: false },
    fallenFanatic: { entry: 37890, display: 30967, attackable: false, staysDead: false },
    fallenAdherent: { entry: 37949, display: 30965, attackable: false, staysDead: false },
  },
  timers: { wave: EVENT_SUMMON_WAVE_P1 },
  counters: {},
  spawn: (world, at, facing) => spawnDeathwhisper(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by),
  systems: { ai: [deathwhisperAI, cultistsAI], effects: [deathwhisperGround] },
  hooks: { damage: damageTaken },
  triggers: [
    { id: "barrier", label: { enGB: "{spell:70842} holds", deDE: "{spell:70842} hält" }, when: { aura: "manaBarrier" } },
    {
      id: "wave-soon", lead: 5,
      label: { enGB: "The seconds before a wave of cultists", deDE: "Die Sekunden vor einer Welle von Kultisten" },
      when: { all: [{ aura: "manaBarrier" }, { timer: "wave", within: "lead" }] },
    },
    {
      id: "adds", label: { enGB: "A cultist stands", deDE: "Ein Kultist steht" },
      when: { any: CULTIST_KINDS.map((kind) => ({ alive: kind })) },
    },
    { id: "phase-two", edge: true, label: { enGB: "{spell:70842} is broken", deDE: "{spell:70842} ist gebrochen" }, when: { all: [{ engaged: true }, { not: { aura: "manaBarrier" } }] } },
  ],
  zones,
  marks,
  pursuits: () => [],
  incapacitating: [],
  // The default kill order (a playbook's own replaces it): every cultist before her, each by the
  // school that hurts it (the reanimated ones' Determination); the tanks take them all.
  targets: [
    { unit: "reanimatedFanatic", roles: ["ranged", "tank"] },
    { unit: "reanimatedAdherent", roles: ["melee", "hunter", "tank"] },
    ...["adherent", "empoweredAdherent", "fanatic", "deformedFanatic"].map((unit) => ({ unit, roles: ["tank", "melee", "ranged", "hunter"] as const })),
  ],
  mechanics: {
    "reach-physical": {
      rule: "reach", units: ["fanatic", "deformedFanatic", "adherent", "empoweredAdherent", "reanimatedAdherent"],
      label: {
        enGB: "A cultist that physical damage hurts, out of these slots' reach from their spot: they go into reach, kill it and go back.",
        deDE: "Ein Kultist, dem körperlicher Schaden schadet, außerhalb der Reichweite dieser Gruppen: Sie gehen in Reichweite, töten ihn und gehen zurück.",
      },
    },
    "reach-magic": {
      rule: "reach", units: ["fanatic", "deformedFanatic", "adherent", "empoweredAdherent", "reanimatedFanatic"],
      label: {
        enGB: "A cultist that magic hurts, out of these slots' reach from their spot: they go into reach, kill it and go back.",
        deDE: "Ein Kultist, dem Magie schadet, außerhalb der Reichweite dieser Gruppen: Sie gehen in Reichweite, töten ihn und gehen zurück.",
      },
    },
  },
  reactions: {},
  starts: [],
};
```

`TargetRule.roles` is `readonly Role[]`. If `as const` does not fit there, write the four entries out by hand.

- [ ] **Step 4: Register her** in `src/engine/bosses/index.ts`: `import { deathwhisper } from "./deathwhisper/index.ts";` and `{ marrowgar, deathwhisper }`.

- [ ] **Step 5:** `npm run typecheck`. Fix what tsc names (the texts.json type, readonly arrays). The engine gate test must still pass: it skips `src/engine/bosses/`.

### Task 5: Her playbook, after the guides

**Files:**
- Create: `server/playbooks/deathwhisper.json`

- [ ] **Step 1:** The playbook:
  - `version` 2, `boss` "deathwhisper", `title` "Lady Deathwhisper".
  - `middle`: her spawn [−634.7, 2211.4]. `entrance`: the foot of the stairs [−550, 2211.9].
  - `sources`: the two guides' URLs. `allow`: ["avoid aoe"].
  - Slots as Marrowgar's: mt, ot, melee, ranged, healers, hunters. No baits.
  - The kill order (`targets`):

    | Unit kind | Slots |
    | --- | --- |
    | reanimatedFanatic | ranged, mt, ot |
    | reanimatedAdherent | melee, hunters, mt, ot |
    | adherent | all but healers |
    | empoweredAdherent | all but healers |
    | fanatic | all but healers |
    | deformedFanatic | all but healers |

  - Mechanics:
    - `reach-physical` for melee and hunters ("Cultists in reach");
    - `reach-magic` for ranged.

  The phases, in this order:

  | Phase | When | mt | ot | melee | ranged, healers, hunters |
  | --- | --- | --- | --- | --- | --- |
  | countdown | countdown | pull | fixed [−560, 2207] | fixed [−560, 2211] | fixed [−560, 2215] |
  | pull | pull (lead 2) | same-phase | same-phase | same-phase | same-phase |
  | phase-two | phase-two | fixed [−627, 2211.4] | fixed [−610, 2200] | boss, 7 yd, 180° | fixed [−606, 2211] |
  | adds | adds | fixed [−610, 2186] (the left side, by the torches) | fixed [−610, 2236] (the right side) | boss, 7 yd, 0° | fixed [−606, 2211] |
  | wave-soon | wave-soon (lead 5) | as adds | as adds | as adds | as adds |
  | normal | normal | fixed [−612, 2200] | fixed [−612, 2222] | boss, 7 yd, 0° | fixed [−606, 2211] |

  Notes and labels go in both languages: mt and ot "Take the adds of your side before they reach the raid" / "Nimm die Adds deiner Seite, bevor sie den Schlachtzug erreichen", and so on. Check them with `requireWords`. The spots are 28 yd from her, within the ranged's reach (30 + both hitboxes) and the healers' 40 yd of the tanks.

- [ ] **Step 2:** `node --test tests/engine-scenario.test.ts` (Task 1's test). Expected: passes.

### Task 6: Her fight in node tests

**Files:**
- Test: `tests/engine-deathwhisper.test.ts`

- [ ] **Step 1: The tests**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { simulate } from "../src/engine/recording.ts";
import { step, run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { dealDamage, hasAura } from "../src/engine/combat.ts";
import { DEATHWHISPER } from "../src/engine/bosses/deathwhisper/script.ts";

const book = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
const S = DEATHWHISPER.spells;

function pulled(seed = 1) {
  const s = buildScenario({ playbook: book, seed, start: "pull", difficulty: "10n" });
  const her = s.world.units.find((u) => u.kind === "boss")!;
  for (let i = 0; i < 400 && !her.ai.engaged; i++) step(s.world, s.systems);
  assert.ok(her.ai.engaged, "she is pulled");
  return { ...s, her };
}

test("her figures: AzerothCore's health and mana (creature guid 201129), on her dais", () => {
  const { world } = buildScenario({ playbook: book, seed: 1, start: "pull", difficulty: "10n" });
  const her = world.units.find((u) => u.kind === "boss")!;
  assert.deepEqual([her.maxHp, her.power, her.maxPower, her.combatReach], [3346800, 3264800, 3264800, 6]);
});

// The wave is due at 5 s, but she casts Shadow Bolt then (2 s casts every 2.1 s), and no event of hers
// runs while she casts (UpdateAI l.341–342): it comes as the bolt ends, at about 6.1 s.
test("the pull: her barrier, her yell, a Shadow Bolt within 2 s and the first wave after 5 s at the left doors", () => {
  const { world, systems, her } = pulled();
  const t0 = world.time;
  assert.ok(hasAura(her, S.manaBarrier));
  assert.ok(eventsOf(world.events, "say").some((e) => e.unit === her.id && e.text === DEATHWHISPER.texts.aggro));
  run(world, 7000, systems);
  const bolt = eventsOf(world.events, "cast").find((e) => e.spell === S.shadowBolt);
  assert.ok(bolt && bolt.t - t0 <= 2050, "a Shadow Bolt is cast at 2 s");
  const wave = world.units.filter((u) => u.kind === "fanatic" || u.kind === "adherent");
  assert.deepEqual(wave.map((u) => u.kind), ["fanatic", "adherent", "fanatic"]);
  for (const u of wave) assert.ok(u.pos.y < 2175 && Math.abs(u.z! - 51) < 0.6, `${u.kind} at ${u.pos.y}, ${u.z}`);
});

test("the barrier: what she takes comes back each second from her mana; a hit at least her mana breaks it", () => {
  const { world, systems, her } = pulled();
  const p = world.units.find((u) => u.kind === "player")!;
  dealDamage(world, p, her, 0, 100000);
  const mana = her.power!;
  run(world, 1000, systems);
  assert.equal(her.hp, her.maxHp);
  assert.ok(her.power! <= mana - 100000, `mana ${her.power}`);
  her.power = 5000;
  dealDamage(world, p, her, 0, 8000);
  assert.ok(!hasAura(her, S.manaBarrier), "the barrier is gone");
  assert.equal(her.hp, her.maxHp - 3000);
  assert.ok(eventsOf(world.events, "say").some((e) => e.text === DEATHWHISPER.texts.phase2));
  assert.ok(her.threat.every((v) => v === undefined || v === 0), "threat is reset");
  const bolts = eventsOf(world.events, "cast").filter((e) => e.spell === S.shadowBolt).length;
  run(world, 10000, systems);
  assert.equal(eventsOf(world.events, "cast").filter((e) => e.spell === S.shadowBolt).length, bolts, "no Shadow Bolt in phase 2");
});

test("a reanimated fanatic takes 1 % of physical damage, a reanimated adherent 1 % of magic", () => {
  const { world, systems } = pulled();
  run(world, 7000, systems);
  const melee = world.units.find((u) => u.role === "melee")!, mage = world.units.find((u) => u.role === "ranged")!;
  const f = world.units.find((u) => u.kind === "fanatic")!, adh = world.units.find((u) => u.kind === "adherent")!;
  f.auras.push({ spell: S.fanaticsDetermination, until: Infinity, source: f.id });
  adh.auras.push({ spell: S.adherentsDetermination, until: Infinity, source: adh.id });
  const [fh, ah] = [f.hp, adh.hp];
  dealDamage(world, melee, f, 0, 10000); dealDamage(world, mage, f, 0, 10000);
  dealDamage(world, melee, adh, 0, 10000); dealDamage(world, mage, adh, 0, 10000);
  assert.equal(fh - f.hp, 100 + 10000);
  assert.equal(ah - adh.hp, 10000 + 100);
});

test("a whole 10N run after her playbook: the barrier breaks, the cultists die, the tanks hold them, and she dies", () => {
  for (const seed of [1, 2, 3]) {
    const r = simulate({ playbook: book, seed, start: "pull", difficulty: "10n", seconds: 600 });
    const value = (id: string) => r.summary.checks.find((c) => c.id === id)?.value;
    assert.equal(r.summary.over, "boss", `seed ${seed}: ${r.summary.over}, deaths ${r.summary.deaths.join(", ")}`);
    assert.ok(typeof value("barrier") === "number", `seed ${seed}: the barrier broke`);
    assert.ok((value("cultistsKilled") as number) >= 6, `seed ${seed}: cultists killed ${value("cultistsKilled")}`);
    const taunts = r.events.filter((e) => e.e === "spell" && (e.spell === 56222 || e.spell === 62124));
    assert.ok(taunts.length >= 2, `seed ${seed}: the tanks taunt the adds`);
  }
});
```

- [ ] **Step 2: Run them**

Run: `node --test tests/engine-deathwhisper.test.ts`
Expected: all pass. If the whole run fails, read it before touching a figure:
- `node tools/sim.ts` with her playbook (its `--boss`/playbook option, or the code's default);
- the checks;
- the deaths and when they happen.

A failing run is a finding (a placement, a reach, a taunt), not a threshold to loosen.

### Task 7: The pages show her, and the check

- [ ] **Step 1:** `npm run typecheck`, `npm test`, `node tools/golden.ts` (36 identical), `node --test tests/engine-gate.test.ts`.
- [ ] **Step 2: The browser.** Open `tactics.html?locale=deDE&boss=deathwhisper`:
  - the boss chooser lists "Lady Todeswisper";
  - her room shows in 2D and 3D;
  - the preview runs to her death;
  - the adds appear with their icons;
  - the zones show;
  - the results tab shows her four checks in deDE and enGB;
  - no errors.

  Open `training.html?locale=deDE&boss=deathwhisper&start=pull&watch`:
  - she yells at the pull;
  - the bots stand on the floor and the stairs (z).

  Fix what the pages need for her: names, icons, displays. Keep the HUD mana bar and the editor's kill-order list for D3.
- [ ] **Step 3:** Run `node tools/check-text.ts` if it covers the training pages. Otherwise check the editor's texts by hand in both locales.
- [ ] **Step 4:** Add a D2 entry to `docs/NIGHT-REPORT.md`, with the guides' sources and what is [I] or left out. Then ask the owner to commit.
