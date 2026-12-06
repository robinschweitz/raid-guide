# Protection Paladin S6b (the paladin against the AzerothCore reference server) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Protection Paladin of S6a checked against the AzerothCore reference server. Paritypal, the paladin's reference character
(Durgur's race, premade and gear; made in S6a Task 1), plays a fixed program of the kit through the reference client's real cast path,
at two Heroic Training Dummies, against an attacking level 83 NPC with a bot healer in his party, at undead NPCs, and for a friend
under attack. A tool stores what the server sent. Tests replay the logged events through the engine's own code and compare:
- **exactly:** each white swing and strike as one roll of the engine's chain; Shield of Righteousness at the block-value cap; Hammer of
  the Righteous and its chain; Holy Shield's damage per block; Consecration's ticks; Holy Vengeance's stacks and ticks; the seal's
  damage by stacks; Judgement of Vengeance by stacks; Avenger's Shield; Exorcism and Holy Wrath (Exorcism's certain crit at undead);
  Hand of Reckoning's 67485; Holy Shield's and Redoubt's charges dropping; Ardent Defender's absorb and its cheat-death heal, with and
  without Divine Plea; Lay on Hands with and without Divine Plea; Sacred Shield's absorbs and their cooldown; the mana (costs, Divine
  Plea's ticks, Spiritual Attunement, Judgement of Wisdom, Sanctuary); threat with Righteous Fury per event; the taunts' threat copy;
- **coarsely, in 4.5 σ bands** (the owner's rule): block with and without Holy Shield, crit, Redoubt's 10 %, Judgement of Wisdom's
  15 procs a minute, the Libram's 70 %, dodge and parry.

Deliberate engine errors must fail these tests (`tools/parity-mutants.ts --suite paladin`).

It also settles what S6a left to S6b (night report "Protection Paladin S6a", runner.ts "Open points S6a adds"):
- the main hand's damage range 0.3 below the sheet's (tests/engine-sheet-parity.test.ts l.49–52: GetAttackTime 2599 against 2600);
- which of Righteous Defense's two paths casts 31790, and in what order (31789's DUMMY, SE l.738–766, and its trigger 31980 through
  spell_pal_righteous_defense, PAL l.1127–1176);
- whether Ardent Defender's 66235 feels Divine Plea's −50 % [Fable, 5 Dec 2026], and Lay on Hands (it must not);
- Vindication 26017 as Hand of Reckoning's precast and from its own proc;
- Blood Draining's double heal (it needs the enchant, which no GM command puts on: named under "not verified" unless a way is found).

**Architecture:**
- **No engine change before the captures,** except a cause the sheet check (Task 4) finds; then before the captures, with golden.
- **Decoders:** the existing ones carry every field the paladin needs (block in SMSG_ATTACKERSTATEUPDATE, charges in SMSG_AURA_UPDATE's
  stack byte, absorbs in every damage log, energizes, heals, threat lists, update values). Task 1 pins them on paladin packets.
- **The tool** `tools/parity-paladin.ts`, on the shared drive (`tools/parity-drive.ts`) and S2b's exports (`ServerClock`,
  `stampClocks`, `decodeKept`, `jsonable`, `guidText`, `goXyz`, `spawn`, `target`, `objects`, `position` from `tools/parity-dk.ts`).
  Four captures, a few minutes each, into `tests/fixtures/spells/paritypal-{dummy,npc,undead,defense}.json`.
- **The view** `tests/parity-paladin-view.ts`, after S1b2's `View` and S2b's `DkView`: Paritypal's sheet from the buffs the log shows,
  the units, the auras of each moment from SMSG_AURA_UPDATE (stacks and charges), each packet's server time. The exact tests call the
  engine's own functions per logged event on the units as the view holds them at that moment (S1b2's method: the rolls a logged value
  implies, `rollsGiving`), and a ledger replays threat and mana event by event. No full replay of the fight (S2b's DkReplay): the
  paladin has no rune state whose history the comparisons need, and every amount the spec lists is a function of the moment's auras.

**Tech Stack:** TypeScript (Node 24, `node --test`). The reference client is the FrameXML browser client of tag `full-client-2026-11-20`,
run against the AzerothCore containers and mod-playerbots, through `tools/agent.ts`.

**Spec:** `docs/superpowers/specs/2026-12-05-prot-paladin-s6-design.md`, section "S6b: parity with the reference server" (build step
2). The pattern is S2b (`2026-11-24-blood-dk-s2b.md`) and S3b (`2026-11-25-resto-druid-s3b.md`). It checks S6a (committed: 39bfab8,
d6bb2f2).

---

## Rules for every task

- **AzerothCore's code wins.** Cite file and line. The abbreviations follow the spec, all under `.pb-build/src/server`: PAL, S, SE, SA,
  SAE, U, P, TM; also CM = scripts/Commands/cs_misc.cpp, CC = scripts/Commands/cs_cast.cpp, PB = `.pb-build/modules/mod-playerbots/src`.
  Where this plan and the code differ, follow the code and report it.
- **Do not commit, do not push.** The controller commits the checked stage. Stage nothing either (the controller's rule for S6b).
- **Golden:** `node tools/golden.ts` prints `all 36 runs identical` after every task. An engine fix that changes it is a declared golden
  step: `node tools/golden.ts --save` before it, `--first-diff-from`, the sims (Marrowgar 10N and 25H, Deathwhisper 10N and 10H,
  Saurfang 10N, seeds 1, 7 and 42), each change explained in the night report, `--write` only if no boss stops dying and nothing is
  unexplained.
- **Tests:** `npm test` (1692 pass, 2 skipped at the start; the known todo Deathwhisper wave test is allowed), `npx tsc --noEmit -p .`.
- **Questions** go to Fable through the controller: report NEEDS_CONTEXT with the question and a recommendation. Never ask the owner.
- **Live constraints (Tasks 4–9):**
  - **One browser tab** with the reference client (the preview servers `gateway`, run with `--test-login --agent`, and `web`).
  - **Never edit `src/` while a capture runs.**
  - **Never touch `.env`, `server/runtime/` or credentials, never type a password.** Database reads run inside the container with its
    own variable (`docker exec … sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" …'`), `select` only. Config values by key (`readConfig`).
  - GM commands act on Paritypal, his bot and the units he spawns only. `.aura`, `.unaura`, `.learn`, `.unlearn`, `.damage` and
    `.cooldown` act on the selection (CM l.651, l.722, l.3240–3270, l.1276–1302): the tool clears or sets the target before each.
  - Through the Bash tool, `MSYS_NO_PATHCONV=1` for anything that types a leading `/` or `.`.
  - **No god mode** (S2b's header: it rewrites every damage log and stops the health-reading absorbs). `.gm off`: CombatManager.cpp
    l.68 refuses combat with a game master.
- **What S2b, S3b and S5b learned live, kept here:**
  - placement through `.go xyz` with the map and an orientation (S2b's `goXyz`), never `camera --face` alone;
  - lost clicks: a unit is targeted by click with retries (`target`), friends by `TargetUnit('party1')`; the tool checks
    `UnitGUID('target')` after each targeting;
  - every kit spell, premade talent and glyph checked with `IsSpellKnown`, the missing ones `.learn`ed;
  - one whisper to a bot per call (S3b); one `.aura` per world update in the order wanted (S5b);
  - the clock per run (ServerClock), every time tolerance `MapUpdateInterval + jitter`;
  - casts through `CastSpellByID` at the current target (SpellApi.ts l.170 ignores a unit argument);
  - triggered spells without a visual send no SMSG_SPELL_GO: the view never needs one for them.

---

## The character, the units and the setup (read in the reference database for this plan, read-only, 6 Dec 2026)

**Paritypal:** acore_characters `characters` guid 107, account 2 (WEBTEST, GM level 3), Dwarf (race 3) Paladin, level 80, in Dun
Morogh (map 0, −6240, 331, 383). S6a Task 1 made him with `tools/parity-character.ts setup paladin:tank` and read the sheet fixture
`tests/fixtures/sheets/paladin-tank.json` (5 Dec 2026). Durgur is a Dwarf too (src/training/Looks.ts).

**The units** (acore_world `creature_template`):

| Entry | Name | Level | Type | Faction | Script | Use |
| --- | --- | --- | --- | --- | --- | --- |
| 31146 | Heroic Training Dummy | 83 | 9 mechanical | 7 | npc_training_dummy | the dummy capture (two of them) |
| 32854 | Unkillable Test Dummy 83 Warrior | 83 | 7 humanoid | 7 | none | the NPC and defense captures (S2b's) |
| 28104 | Enraged Skeleton | 80 | 6 undead | 14 | none | the undead capture (Task 8 confirms it attacks and is not stun-immune) |

The dummy is not undead, so Exorcism's certain crit (U l.9079–9093) and Holy Wrath's stun need the undead capture (spec capture 3).

**The bot:** a priest from mod-playerbots (`.playerbots bot addclass priest`, as S5b's `addclass dk`), invited into Paritypal's party.
- In the `attune` segment it heals Paritypal with its own strategies (Spiritual Attunement needs a heal by another unit from a positive
  spell, PAL l.1410–1425). Everywhere else it is passive (`co +passive`, `nc +passive`, PB PassiveMultiplier.cpp l.13–31).
- Its absorbs and its cheat death are unlearned first (`.unlearn <id> all` on it): Power Word: Shield, Divine Aegis, Guardian Spirit, Pain
  Suppression, so that every absorb on Paritypal is his own. A stray aura on Paritypal is the view's error (Task 10).
- In the defense capture it is the friend the NPCs attack.

**What the server sends, and where the comparisons read it:**

| What | Writer | Read for |
| --- | --- | --- |
| white swings, blocks | SMSG_ATTACKERSTATEUPDATE, `Unit::SendAttackStateUpdate` U l.6700–6785 (decoder exists) | swings (a), the NPC's swings at him: block, dodge, parry, absorbs |
| spell damage | SMSG_SPELLNONMELEEDAMAGELOG U l.6510–6560 (exists): damage, absorbed, resisted, blocked, crit | every strike and spell, Holy Shield's 48952 damage, the seal's 42463, 31804, 67485 |
| ticks | SMSG_PERIODICAURALOG U l.6628–6674 (exists): Holy Vengeance 31803, Consecration's 48819 area (its trigger 48819 → the tick spell), Divine Plea's OBS_MOD_POWER (aura 21: power, amount) | ticks, Divine Plea's mana |
| energizes | SMSG_SPELLENERGIZELOG U l.8188–8192 (exists): 31786 Spiritual Attunement, 20268 Judgement of Wisdom, 57319 Sanctuary, 54428's | mana |
| heals | SMSG_SPELLHEALLOG U l.8152–8167 (exists): 66235, Lay on Hands 48788, the bot's heals | Ardent Defender, Lay on Hands, Spiritual Attunement's base |
| auras, stacks and charges | SMSG_AURA_UPDATE: `uint8(StackAmount ? GetStackAmount() : GetCharges())` (SA l.211–213; decoder exists, `stacks`) | Holy Vengeance's stacks, Holy Shield's and Redoubt's charges, Sacred Shield's 58597 |
| threat | SMSG_(HIGHEST_)THREAT_UPDATE TM l.888–906 (exists, S3b): `uint32(threat × 100)` per available victim | threat (n), taunts (o) |
| health and mana | SMSG_(COMPRESSED_)UPDATE_OBJECT values (exists, S3b), SMSG_POWER_UPDATE (exists) | the absorbs' health, mana windows |
| a cast and its targets | SMSG_SPELL_START/GO (exist): hit and miss lists, the power left (S l.4950–4951, l.5052–5053) | launches, chains, costs |

---

## File structure

| File | Responsibility |
| --- | --- |
| `tests/parity-spells-decode.test.ts` (modify) | paladin-shaped tests of the existing decoders |
| `tools/parity-paladin.ts` (create) | `setup`, `probe`, `config`, `dummy`, `npc`, `undead`, `defense`, `done`; the program `nextPal`; the fixture type |
| `tests/parity-paladin.test.ts` (create) | the tool's pure parts: the program, its 969, the segments |
| `tests/fixtures/spells/paritypal-dummy.json`, `-npc.json`, `-undead.json`, `-defense.json` (create, by the tool) | the captures |
| `tests/fixtures/sheets/paladin-tank.json` (maybe modify, Task 4) | the sheet re-read after a fresh login |
| `src/engine/character/sheet.ts` (modify only if Task 4 finds the cause) | the main hand's attack time as the server's float sequence |
| `tests/parity-paladin-view.ts` (create) | the view: sheet, units, auras by packet, server times, the engine calls per event |
| `tests/parity-paladin-view.test.ts` (create) | the view's own check against the engine's runner |
| `tests/engine-pal-parity.test.ts` (create) | the exact comparisons |
| `tests/engine-pal-parity-stats.test.ts` (create) | the coarse statistics |
| `tools/parity-mutants.ts`, `tests/parity-mutants.test.ts` (modify) | the `paladin` suite |
| `docs/NIGHT-REPORT.md` (modify) | the S6b entry |

---

### Task 1: The decoders on paladin packets

**Files:**
- Test: `tests/parity-spells-decode.test.ts`
- Modify (only if a field is wrong): `tools/parity-spells-decode.ts`

- [ ] **Step 1: Read the writers.** Confirm, with lines:
  - a blocked swing: HITINFO_BLOCK 0x2000 and the blocked u32 after the two u32 zeros (U l.6761–6762); a full block's victim state
    (VICTIMSTATE_BLOCKS 4? read Unit.h l.84–95) and HITINFO_FULL_BLOCK if any;
  - SMSG_AURA_UPDATE's stack byte is the charges for an aura without StackAmount (SA l.211–213): Holy Shield 48952 (charges in the
    DBC), Redoubt's 20132 (5 charges), Holy Vengeance 31803 (StackAmount 5);
  - SMSG_SPELLNONMELEEDAMAGELOG's blocked field for a melee spell (Shield of Righteousness can be blocked, U l.3305–3329) and its absorb.
- [ ] **Step 2: Write the tests** (the file's `packed`, `u32`, `hex` helpers exist):

```ts
const PAL = 0x000000000000006bn, DUMMY = 0xf130007a9a000101n, NPC = 0xf130008056000102n;

test("SMSG_ATTACKERSTATEUPDATE: the NPC's swing at the paladin, blocked (HITINFO_BLOCK, U l.6761–6762)", () => {
  // hit info, attacker, target, damage, overkill, one part (school 1, f32 damage, u32 damage), victim state 1 (hit), 0, 0, blocked
  const bytes = [...u32(0x2 | 0x2000), ...packed(NPC), ...packed(PAL), ...u32(57), ...u32(0), 1, ...u32(1), ...f32(57), ...u32(57), 1, ...u32(0), ...u32(0), ...u32(130)];
  const d = decodeAttackerStateUpdate(hex(bytes));
  assert.equal(d.outcome, "block"); assert.equal(d.blocked, 130); assert.equal(d.damage, 57);
});

test("SMSG_AURA_UPDATE: Holy Shield's charges and Holy Vengeance's stacks share the byte (SA l.211–213)", () => {
  const flags = 0x01 | 0x08 | 0x20; // effect 0, AFLAG_CASTER (no packed caster), AFLAG_DURATION
  const shield = [...packed(PAL), 3, ...u32(48952), flags, 80, 7, ...u32(10_000), ...u32(9_800)];
  assert.equal(decodeAuraUpdate(hex(shield)).auras[0]!.stacks, 7);
  const vengeance = [...packed(DUMMY), 9, ...u32(31803), 0x01 | 0x20, 80, 4, ...packed(PAL), ...u32(15_000), ...u32(15_000)];
  assert.deepEqual(decodeAuraUpdate(hex(vengeance)).auras[0], { slot: 9, spell: 31803, flags: 0x21, level: 80, stacks: 4, caster: PAL, maxDuration: 15_000, duration: 15_000 });
});

test("SMSG_SPELLNONMELEEDAMAGELOG: Shield of Righteousness blocked, Holy Shield's damage, a seal hit (U l.6510–6560)", () => {
  // Fill after Step 1's reading of the field order, with blocked > 0 on 61411 and absorb 0.
});
```

  Correct the flag and state constants to Step 1's reading.
- [ ] **Step 3: Run:** `node --test tests/parity-spells-decode.test.ts`. A failing existing decoder is a finding: fix it after its writer.

---

### Task 2: The tool's pure parts

**Files:**
- Create: `tools/parity-paladin.ts` (head and pure parts)
- Test: `tests/parity-paladin.test.ts`

- [ ] **Step 1: The tests**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextPal, SPELL, SIX, NINE, type PalState } from "../tools/parity-paladin.ts";

const base = (o: Partial<PalState> = {}): PalState => ({ at: 0, segment: "dummy", usable: () => true, lastWasSix: false, auras: new Set(), targetPct: 100, ...o });

test("the 969: a 6 never follows a 6, a 9 follows it; after an empty GCD the 6 is free again (spec, Fable's answer 1)", () => {
  assert.ok(SIX.includes(nextPal(base())!));
  assert.ok(NINE.includes(nextPal(base({ lastWasSix: true }))!));
});
test("Holy Shield first among the 9s when it is down; Sacred Shield when missing on him; Consecration; then the judgement in turn", () => {
  assert.equal(nextPal(base({ lastWasSix: true })), SPELL.holyShield);
  assert.equal(nextPal(base({ lastWasSix: true, auras: new Set([SPELL.holyShield]) })), SPELL.sacredShield);
});
test("the dummy segment rotates the judgements and casts Avenger's Shield, Exorcism, Holy Wrath and Hand of Reckoning in the 9's place", () => {
  // Over 40 decisions with every spell usable, each of JoW, JoL, JoJ, 48827, 48801, 48817 and 62124 is chosen at least once.
});
test("Divine Plea whenever it is off (the T10 4P rule of S6c1), off the GCD; Righteous Fury and the seal kept up", () => {});
test("the undead segment: Exorcism, Holy Wrath, and Hammer of Wrath below 20 % only", () => {
  assert.equal(nextPal(base({ segment: "undead", targetPct: 15, lastWasSix: true })), SPELL.hammerOfWrath);
});
```

- [ ] **Step 2: Run them to see them fail** (`node --test tests/parity-paladin.test.ts`).
- [ ] **Step 3: Write the head and the program.** `SPELL` (the kit, KITS["paladin:tank"]), `AURA` (Holy Vengeance 31803, Holy Shield
  48952, Redoubt's 20132, Sacred Shield's 53601 and 58597, Divine Plea 54428, Ardent Defender's 66233, Forbearance 25771, Righteous
  Fury 25780, Seal of Vengeance 31801, Libram 67371, Deliverance 70760, the judgement debuffs 20184–20186, JotJ 68055, Heart of the
  Crusader 54499, Vindication 26017), `LOGGED` (42463, 31804, 67485, 31790, 66235, 31786, 20268, 57319, 63521), `SIX` and `NINE`, and:

```ts
export type PalSegment = "dummy" | "tank" | "attune" | "ardent" | "threat" | "undead" | "defense";
export interface PalState {
  at: number; segment: PalSegment;
  /** The spell is in the kit, its cooldown over, its mana there, its target fit (GetSpellCooldown, UnitPower, IsUsableSpell). */
  usable: (spell: number) => boolean;
  /** The last GCD spell was a 6 and the GCD since has not been empty (the spec's lastCast, Fable's answer 1). */
  lastWasSix: boolean;
  /** Paritypal's own auras of the program (Holy Shield, Sacred Shield, Divine Plea, Righteous Fury, the seal). */
  auras: ReadonlySet<number>;
  /** The target's health percent (Hammer of Wrath at 20 % or below). */
  targetPct: number;
  /** The program's own count, so the dummy segment turns through the judgements and the AoE spells. */
  turn?: number;
}
/**
 * The fixed program, the guide's 969 (spec "The rotation for S6c1"), widened so that each kit spell is captured:
 * 1. off the GCD: Righteous Fury and the seal when missing; Divine Plea when off (not in `ardent`, which sets it itself);
 * 2. a 6 unless the last was a 6: Shield of Righteousness, Hammer of the Righteous;
 * 3. a 9: Holy Shield when down; Sacred Shield when missing; Hammer of Wrath at 20 % or below; Consecration; then in turn (`turn`):
 *    Judgement of Wisdom, of Light, of Justice, Avenger's Shield, Exorcism, Holy Wrath, Hand of Reckoning (dummy, undead);
 *    at the NPC only the judgements (no AoE: one unit);
 * 4. the undead segment: Exorcism and Holy Wrath first among the 9s, then the rest.
 */
export function nextPal(s: PalState): number | undefined { /* as described */ }
```

- [ ] **Step 4: Run the tests and tsc.**

---

### Task 3: The tool's live parts

**Files:**
- Modify: `tools/parity-paladin.ts`

- [ ] **Step 1: Read what the program needs** in the reference client: `IsUsableSpell` and `GetSpellCooldown` for the kit,
  `UnitPower('player', 0)`, `UnitHealth('target')`, `TargetUnit('party1')`, `InviteUnit`, and that Righteous Defense goes at the
  current (friendly) target through `CastSpellByID`.
- [ ] **Step 2: Write the commands** (each through the drive, as parity-dk.ts):
  - **`setup dummy|npc|undead|defense`:** S1b2's collector, `ClearTarget()`, `.gm off`, `.cheat god off`; `.learn` every missing kit
    spell, premade talent and glyph (`kitCheckFor`, refusing on a gap); the buffs `specOf("paladin","tank").self + RAID_BUFFS` and then
    Greater Blessing of Sanctuary 25899 last (one caster's Greater Blessings replace each other: Sanctuary stays, the mana segment needs
    its 57319), one `.aura` per world update; the units:
    - dummy: two 31146 as S2b (SIDE 2.5 yd apart, Paritypal 3 yd in front, facing them, `goXyz` with the orientation);
    - npc: one 32854 8 yd ahead (it walks to him once attacked), the bot priest in the party, its absorbs unlearned, passive;
    - undead: one 28104 8 yd ahead, `.modify hp` on it to 1 000 000 if CM allows it for a creature (read HandleModifyHPCommand),
      else spawned again when it dies;
    - defense: the bot 6 yd aside, `stay`, two 32854 spawned at the bot and made to attack it (the bot attacks with `co -passive` and
      `attack` whispered while Paritypal targets the NPC; read PB's attack command), Paritypal passive until the program starts.
  - **`probe`:** three swings, one Shield of Righteousness, one Judgement; print the decoded packets, the clock and the auras.
  - **`config`:** `readConfig` with MapUpdateInterval, MinWorldUpdateTime, Rate.Mana, SpellQueue.Enabled, SpellQueue.Window.
  - **`dummy [--minutes 8]`:** the program at the dummies with `StartAttack`; the buffs kept (S2b's `Buffs`); the 969 counted.
  - **`npc --segment tank|attune|ardent|threat [--minutes n]`:**
    - `tank`: the program against the NPC (blocks with and without Holy Shield: Holy Shield is left down every other minute).
    - `attune`: the bot active (`co -passive`), Paritypal `.damage`d to 60 % every 20 s so it heals; the program goes on.
    - `ardent` (the bot passive): 1. `.damage` to 30 %, NPC hits below 35 % (the 20 %), 2. `.damage` to 150 health, the next NPC hit is
      lethal: 66235 (with Divine Plea held), then `.unaura 66233`; again without Divine Plea (`.unaura 54428`, not recast); 3. Lay on
      Hands on himself with and without Divine Plea, each after `.cooldown 48788` and `.unaura 25771`. The tool stops before a hit that
      would kill him with 66233 held (health below one NPC hit and 66233 up: `.damage` is never sent then; the healer is not needed).
    - `threat`: the seal off (`.unaura 31801`), Holy Shield off, no white swings, Holy Vengeance faded from the NPC; one kit spell each
      2.5 s, so that each 1 s threat update holds at most one spell of his (the NPC's swings at him still give Sanctuary's mana threat).
  - **`undead`:** the program's undead segment, with `.damage` on the NPC to 15 % for Hammer of Wrath.
  - **`defense`:** at each round: the NPCs on the bot (their SMSG_ATTACKSTART at it), then Righteous Defense at the bot; the threat
    packets around it; 10 s later Hand of Reckoning at an NPC whose victim is the bot; the NPCs back to the bot by the bot's taunts or
    by `.combatstop` on Paritypal and the bot attacking again.
  - **`done`:** the units go (`.npc delete` on each), the bot leaves (`.playerbots bot remove`), `.cheat god off`.
- [ ] **Step 3: The fixture** (as S2b's `DkFixture`, plus S3b's threat and update values):

```ts
export interface PalPacket { seq: number; at: number; serverAt: number; opcode: string; d: unknown; run: number }
export interface PalSegment { kind: PalSegmentKind; run: number; fromAt: number; toAt: number; from: number; to: number; note?: string }
export interface PalFixture {
  source: string; taken: string; commits: { azerothcore: string; playerbots: string };
  config: { mapUpdateInterval: number; minWorldUpdateTime: number; manaRate: number };
  player: string; units: { entry: number; guid: string; role: "dummy" | "npc" | "undead" | "friend" }[]; buffs: number[];
  clock: { offset: number; jitter: number }; clocks: { run: number; offset: number; jitter: number; driftPerHour: number }[];
  segments: PalSegment[]; refusals: { serverAt: number; spell: number; error: string }[];
  /** The `.damage` amounts the tool sent, each also logged by the server (SMSG_ATTACKERSTATEUPDATE to the player, CM l.3266–3267). */
  damages: { serverAt: number; unit: string; amount: number }[];
  packets: PalPacket[]; rows: unknown[];
  counts: Record<string, number>;
  wanted: { minutes?: number; choice: string; stopped?: string };
}
```

  KEPT is S2b's without the rune packets, plus the threat packets and the update objects (stored decoded with `decodeUpdateValues` for
  Paritypal, the bot and the units; an update object setting none of their fields is dropped).
- [ ] **Step 4: tsc and the pure tests.**

---

### Task 4: Paritypal after a fresh login, the sheet and the weapon (live)

From here to the end of Task 9, `src/` is not edited, except a cause this task finds (then fixed before Task 5).

- [ ] **Step 1:** `bash tools/parity-login.sh Paritypal` (a fresh login: the Player object applies his items in slot order,
  `_ApplyAllItemMods` P l.7792–7839).
- [ ] **Step 2:** the buffs of the fixture (S6a's list), then `node tools/parity-character.ts read paladin:tank` into a scratch copy;
  compare with the fixture and with the sheet. Read `UnitDamage` and `UnitAttackSpeed`.
- [ ] **Step 3: The 0.3.** The server's GetAttackTime (Unit.h l.923–927) is `uint32(UNIT_FIELD_BASEATTACKTIME / m_modAttackSpeedPct)`.
  The haste rating moves both by each item as it is applied (ApplyRatingMod P l.5450–5468: the old value removed, the new applied,
  ApplyAttackTimePercentMod U l.13134–13151), and the main hand's delay is set into the field by SetAttackTime (Unit.h l.934:
  `delay × m_modAttackSpeedPct`) inside _ApplyWeaponDamage (P l.7182–7189), after its own stats (_ApplyItemBonuses l.6804 on). From the
  fresh login's UnitDamage, derive the server's attack time (UpdateDamagePhysical, SS l.60–90). If it is 2599 after a fresh login,
  build the sequence in sheet.ts (the slots in order, each item's haste rating's remove and apply, the weapon's SetAttackTime) with the
  lines, run the sheet test with the weapon range for `paladin:tank` (remove the exception at engine-sheet-parity.test.ts l.49–52),
  `npm test` and golden. If it is 2600 after a fresh login, the 0.3 was the setup's equip order (not a login state): re-read the
  fixture after the fresh login, and the test drops its exception.
- [ ] **Step 4:** `node tools/parity-paladin.ts config`. Rate.Mana must be 1 (runner.ts `MANA_RATE`), MapUpdateInterval 10.

---

### Task 5: The setup and the probe (live)

- [ ] **Step 1:** `node tools/parity-paladin.ts setup dummy`, then `probe`. Expect the decoded swings, a Shield of Righteousness with
  its block value, the judgement's 20186 or 20185, 31804, 68055, 54499 on the dummy, a clock jitter of tens of ms.
- [ ] **Step 2:** note every aura on Paritypal (SMSG_AURA_UPDATE_ALL) against the sheet's buff list.

---

### Task 6: The dummy capture (live, about 8 minutes)

- [ ] **Step 1:** `node tools/parity-paladin.ts dummy --minutes 8` (resumable).
- [ ] **Step 2: Read it** before writing tests: the counts per spell, Holy Vengeance's stacks over time, the seal hits by stacks, the
  judgements by stacks, the chained Hammer hits, Consecration's ticks per cast, 67485 per Hand of Reckoning, Vindication's 26017 on
  the dummy after Hand of Reckoning (precast, S l.9183–9202) and from swings (its PPM proc), the Libram's procs.

---

### Task 7: The NPC capture (live, four segments, about 15 minutes)

- [ ] **Step 1:** `setup npc`; then `npc --segment tank --minutes 5`, `--segment attune --minutes 3`, `--segment ardent`,
  `--segment threat --minutes 3`.
- [ ] **Step 2: Read it:** blocks with and without Holy Shield; the charges per block (both auras one each, SA l.2248); Redoubt's
  20132 procs; Holy Shield's 48952 damage per block; Sacred Shield's 58597 and its 7 s; the 66235 heals with and without Divine Plea;
  Lay on Hands' heals; the 31786, 20268, 57319 and Divine Plea energizes; the threat updates.

---

### Task 8: The undead capture (live, about 4 minutes)

- [ ] **Step 1:** `setup undead`, `undead --minutes 4`. Confirm in the log that every Exorcism at the undead crits, Holy Wrath's stun
  lands (its aura) and Hammer of Wrath comes only at 20 % or below.

---

### Task 9: The defense capture (live, about 4 minutes)

- [ ] **Step 1:** `setup defense`, `defense --rounds 8`.
- [ ] **Step 2: Read it:** per Righteous Defense, the 31790 auras on the attackers (how many, which, in what order), whether a creature
  gets two (the DUMMY's and the trigger's); the threat of Paritypal on each taunted NPC right after (the taunt copies the highest,
  TM taunt); Hand of Reckoning's 67485 at an NPC whose victim is the bot (SE l.3524–3526), and none at an NPC on him.

---

### Task 10: The view

**Files:**
- Create: `tests/parity-paladin-view.ts`, `tests/parity-paladin-view.test.ts`

- [ ] **Step 1: The view** (`PalView`, after DkView): the sheet `sheetOf({ cls: "paladin", role: "tank", race: 3, icc: false,
  enhancements: false, buffs })` from the fixture's buffs; a world with the dummy module as its boss; units for the capture's GUIDs
  (31146 and 32854 as S2b; 28104 as an undead level-80 creature: creatureOf's type for Exorcism and Holy Wrath); the friend a player
  unit. Per GUID the auras by packet from SMSG_AURA_UPDATE(_ALL) (slots, stacks, charges as `charges` for an aura with proc charges,
  `stacks` for one with StackAmount); each packet's server time (`serverTimes`). `palAt(i)`, `targetAt(guid, i)`. The aura check: an
  aura on Paritypal that changes damage, healing, crit, block, mana or threat and that the view does not know is an error naming it.
- [ ] **Step 2: The view's own check:** in `palLab`, the engine's runner plays a fixed sequence (a swing, Shield of Righteousness,
  Hammer of the Righteous, a judgement, Holy Shield and a block), its events are turned into a fixture (the aura updates with stacks and
  charges, the damage logs), and the view's `palAt` and `targetAt` at each damage give the auras the engine held then.
- [ ] **Step 3:** `node --test tests/parity-paladin-view.test.ts`.

---

### Task 11: The exact comparisons at the dummies and the undead

**Files:** `tests/engine-pal-parity.test.ts` (create)

Each test prints its count and its rolls; "equal" means equal.
- **(a) White swings:** S2b's `swingOf` (weapon roll, table slot, block, glancing) on the view's Paritypal.
- **(b) Shield of Righteousness:** its SCHOOL_DAMAGE value plus `shieldOfRighteousnessBonus` (the capped block value, SE l.663–671,
  Unit.h l.1190–1199), the done and taken bonuses, crit and block as logged.
- **(c) Hammer of the Righteous:** `hammerOfTheRighteousBonus` (SE l.641–660) at the first target and the chain's later ones.
- **(d) Holy Vengeance:** each tick's amount equals the engine's tick at the stacks the view holds (spell_bonus_data 31803); the stacks
  grow by one per white swing or Hammer hit (HandleApplyDoT, PAL l.1946–1960).
- **(e) The seal's 42463:** `percent × stacks / 5` of the stacks before the hit (HandleSeal before HandleApplyDoT, PAL l.1966–1997),
  through the weapon damage chain.
- **(f) Judgement of Vengeance 31804:** +10 % per stack (U l.8464–8478) with its coefficients.
- **(g) Consecration's ticks, Avenger's Shield (its chain), Exorcism and Holy Wrath** at the dummies (no crit forced), **67485**: each a
  roll of the engine's range with the logged crit.
- **(h) Undead:** every Exorcism crits (U l.9079–9093) and equals the engine's crit; Holy Wrath equal; Hammer of Wrath only at 20 %.
- **(i) Mana at the dummies:** each instant's `start.power − go.power` equals `powerCostOf`; Divine Plea's ticks; Judgement of Wisdom's
  20268 amounts.

A failure is a finding: print the packet, the engine's values and the view's auras, find the rule, fix the engine at its source with
the AzerothCore line, then `npm test` and golden.

---

### Task 12: The exact comparisons against the NPC and for the friend

In `tests/engine-pal-parity.test.ts`:
- **(j) Charges:** each block of the NPC's swings while Holy Shield is held lowers its charges by one in the aura update of that block's
  update, and Redoubt's 20132 too when held (Aura::PrepareProcToTrigger SA l.2248); a charge kept is a failure. Holy Shield's 48952
  damage after each block equals the engine's PROC_TRIGGER_DAMAGE (SAE l.6973–6994) with spell_bonus_data 48952.
- **(k) Ardent Defender:** every absorb of an NPC swing below 35 % equals the engine's 20 % of the part below; each cheat death absorbs
  the whole hit and 66235 heals `CountPctFromMaxHealth(uint32(30 × share))` (PAL l.370–389), and the test states whether the heal under
  Divine Plea is the same or half (the spec's open question): the log decides, the engine follows.
- **(l) Lay on Hands:** the heal equals the engine's HEAL_MAX_HEALTH path with the script's difference (PAL l.1069–1078, SE
  l.3909–3936), with and without Divine Plea.
- **(m) Sacred Shield:** each 58597 absorb amount equals the engine's (PAL l.282–318: 75 % of his healing power, Divine Guardian's
  +20 %), and no two procs come closer than the cooldown (7 s with Divine Guardian's EFFECT1) less the tolerance.
- **(n) Threat:** for each NPC threat update listing Paritypal, his value equals `uint32(engine threat × 100)`, the engine's threat
  the sum in f32 of each of his logged events in the server's order: damage × `schoolThreatFactor` (Righteous Fury on holy, the 57340
  link on all) with spell_threat (none of the kit has a row but 498, 20185, 20470), HandleThreatSpells' SpellLevel (S l.5790–5845),
  energizes forwarded halved (U l.8203, and S l.2858–2861 for a paladin's heals), the heals on himself. An event within the tolerance of
  the update may fall on either side (S3b: at most 10 % ambiguous).
- **(o) The taunts:** after each Righteous Defense the threat of Paritypal on each taunted NPC equals that NPC's highest before it
  (TM taunt: the copy), and the count of 31790 per cast equals the engine's (up to 3, SE l.738–766), in the order the log shows; the
  engine's random pick follows the caster's stream [Fable, answer 6]. Hand of Reckoning's 67485 comes exactly at an NPC whose victim
  was not Paritypal.
- **(p) Mana at the NPC:** Spiritual Attunement's 31786 equals 5 % of each effective heal of the bot's on him (PAL l.1410–1449);
  Sanctuary's 57319 on each dodge, parry and block; the windows of S3b's (j) for regeneration (the casting rate in combat: no Intensity).

---

### Task 13: The coarse statistics

**Files:** `tests/engine-pal-parity-stats.test.ts` (create)

S2b's method: the z of an observed count against the sum of the engine's chances at each moment, BAND 4.5, each test printing n,
observed, expected and z:
- the NPC's swings: block with Holy Shield held and without (creatureTable with the view's auras), dodge, parry;
- the paladin's white swing and strike crits (playerTable);
- Redoubt: each NPC hit at him, 10 % (its spell_proc row and the DBC);
- Judgement of Wisdom's 20268: each melee hit at a target holding his 20186, `ppmChance(15)` (procs.ts l.248);
- the Libram: each Holy Vengeance tick with its cooldown ready, 70 %.

Known limits in the file's head: a few hundred NPC swings, a 4.5 σ band sees only gross errors.

---

### Task 14: The deliberate engine errors

**Files:** `tools/parity-mutants.ts`, `tests/parity-mutants.test.ts`

- [ ] `Suite` gains `"paladin"`, `SUITES.paladin` = the three paladin files. The mutants, each `find` exactly once:
  - Righteous Fury on physical damage (threat.ts's school factor: the holy mask test made all schools);
  - the block value uncapped (`blockValueCapped` returns its value);
  - a charge kept after a block (procs.ts's PrepareProcToTrigger charge);
  - HandleApplyDoT before HandleSeal (paladin.ts's order: the stack cast moved first);
  - Judgement of Vengeance without its stacks (damage.ts's +10 % per stack);
  - and, from what the captures see: Holy Shield's coefficient, Ardent Defender's 20 % as 25 %, Sacred Shield's 75 % as 70 %, Exorcism's
    certain crit removed, Spiritual Attunement 10 %, Hammer of the Righteous' count 4 as 3, Holy Vengeance's coefficient.
- [ ] `node --test tests/parity-mutants.test.ts`, `node tools/parity-mutants.ts --suite paladin`, then all suites. Every paladin mutant
  killed; a survivor is a finding: strengthen the comparison, or mark `expectedSurvivor` with the reason.

---

### Task 15: The night report and the gates

- [ ] Append "Protection Paladin S6b: the paladin against the reference server (date)" to `docs/NIGHT-REPORT.md`: built; the setup and
  the values read (clocks, tolerances); the counts; where AzerothCore differed from the plan; the findings with fixes and lines; Fable's
  decisions used; the open [I] points; not verified; the checks.
- [ ] Gates: `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`, `node tools/parity-mutants.ts` (dk, druid, buffs, paladin).

---

## Self-review (written with the plan)

**The spec's S6b, covered:**
- captures 1–4 → Tasks 6–9 (the dummy, the NPC with the bot healer and `.damage`, the undead NPC because 31146 is mechanical, the friend);
- exact: each hit and tick with crits → 11a–h; Shield of Righteousness at the cap → 11b; Holy Shield per block and the charges → 12j;
  Consecration, Holy Vengeance, the seal, Judgement of Vengeance → 11d–g; Avenger's Shield, Exorcism, Holy Wrath, 67485 → 11g–h;
  Ardent Defender and 66235 under Divine Plea → 12k; Sacred Shield → 12m; mana → 11i, 12p; threat → 12n; the taunts → 12o;
- coarse → Task 13; the mutants of the spec's list → Task 14;
- S6a's handover: the replay needs the charges, the stacks and the split in its view → Task 10 (the split, Divine Sacrifice, is not
  in the spec's S6b list and is not captured: it needs a party taking damage; named under "not verified").

**Where exactness has a tolerance, and why:** times within one update plus the jitter; mana per window between known values (S3b);
threat events on an update's edge (either side, at most 10 % ambiguous). Every amount is exact.

**Risks:** the bot's heals and buffs on Paritypal (the view's aura check catches a stray one); the undead NPC dying too fast; the
NPCs not taking the bot in the defense capture; `.damage` to 150 health dying for real if a crit comes (the tool stops when 66233 is
held and the health is below one hit).

**Placeholders:** the steps that say "read" name the function to read; the rule is fixed, only the line is open.
