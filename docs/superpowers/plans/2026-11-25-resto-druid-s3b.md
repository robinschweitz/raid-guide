# Restoration Druid S3b (the druid against the AzerothCore reference server) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Restoration Druid of S3a checked against the AzerothCore reference server. Paritydru, the druid's reference character, heals a raid of player bots through the reference client's real cast path, and a tool stores what the server sent. Tests replay the logged events through the engine's own code and compare:
- **exactly:** every direct heal and HoT tick with its crit and overheal; Lifebloom's bloom at 1, 2 and 3 stacks and its mana back; Swiftmend; Nourish with 0–4 of the druid's HoTs on the target; Tranquility's ticks on the druid's own group only; Wild Growth's target choice across the raid and its decay; the Tree aura on healing taken (with and without the form); mana costs, refunds, Innervate, and regeneration in and out of combat with the five-second rule; healing threat on each enemy of the healed member; Living Seed (a 100 % proc on a crit);
- **coarsely, in wide bands** (the owner's decision for S2): the heal crit rate, Omen of Clarity, Revitalize.

Deliberate engine errors must fail these tests (`tools/parity-mutants.ts`, the S2b tool, extended).

**Architecture:**
- **No engine change before the captures.** S3a built the druid; S3b reads it. The only `src/` change is in the reference client's packet log (Task 2): update objects are kept whole, so that every raid member's health is known at every server update that changes it. The druid's mana shows there only at its 2 s regeneration packet and at each spend or energize (P l.2022–2025: between them the regeneration writes the field with `UpdateUInt32Value` and sends nothing), so the mana is compared per window between those values [Fable, 25 Nov 2026].
- **Decoders** in `tools/parity-spells-decode.ts`: the threat list packets and the value blocks of SMSG_(COMPRESSED_)UPDATE_OBJECT are new. The heal, periodic, energize, power and aura decoders exist from S1b2 and S2b and get druid-shaped tests.
- **The tool** `tools/parity-druid.ts`, on the shared drive `tools/parity-drive.ts` and S2b's `ServerClock`. It has two captures of 15–20 minutes each:
  - `raid`: the stacked raid, members hurt to a fixed pattern with `.damage`, two NPCs on the tank;
  - `mana`: regeneration states, Innervate and the caster-form segment.
- **The replay** `tests/parity-druid-view.ts`, after S2b's `DkReplay`. It builds Paritydru's sheet and a unit for each raid member, with health, maximum, auras and mana from the packets. Then the engine's runner runs in 1 ms steps, the druid's casts are injected at the logged go times with scripted rolls, and the engine's heal log (`casterState(druid).heals`), the units' health, mana and the creatures' `threat` maps are collected.

**Tech Stack:** TypeScript (Node 24, `node --test`). The reference client is the FrameXML browser client of tag `full-client-2026-11-20`, run against the AzerothCore containers, mod-playerbots and mod-wotlk-training, through `tools/agent.ts`.

**Spec:** `docs/superpowers/specs/2026-11-25-resto-druid-s3-design.md` (S3b, build step 2). The pattern is S2b (`docs/superpowers/plans/2026-11-24-blood-dk-s2b.md`; night report "Blood DK S2b"). It checks S3a (night report "Restoration Druid S3a": plans s3a1 and s3a2, staged).

---

## Rules for every task

- **AzerothCore's code wins.** Cite file and line. The abbreviations follow the spec, all under `.pb-build/src/server`:
  - S = game/Spells/Spell.cpp, SE = SpellEffects.cpp, SA = Auras/SpellAuras.cpp, SAE = Auras/SpellAuraEffects.cpp;
  - U = game/Entities/Unit/Unit.cpp, P = game/Entities/Player/Player.cpp, TM = game/Combat/ThreatManager.cpp;
  - D = scripts/Spells/spell_druid.cpp, CM = scripts/Commands/cs_misc.cpp;
  - PB = `.pb-build/modules/mod-playerbots/src`, MGT = `server/mod-wotlk-training/src/MarrowgarTraining.cpp`.
  Where this plan and the code differ, follow the code and report it.
- **Do not commit.** Stage only the files a task names, and do not unstage what S3a staged.
- **Golden:** `node tools/golden.ts` prints `all 36 runs identical` after every task. Nothing in this plan changes the engine before Task 10. A finding fixed in the engine (Tasks 10–11) must keep golden identical or be reported as a declared renewal.
- **Tests:** run `npm test` and `npx tsc --noEmit -p .`. At the start: 1 263 tests, 1 260 pass, 2 skipped, 1 todo.
- **Questions** go to Fable, not the owner (owner, 25 Nov 2026); report them as NEEDS_CONTEXT. Fable's decisions on the first draft are at the end.
- **Live constraints (Tasks 5–8):**
  - **One browser tab only.** No second client.
  - **The controller keeps the reference client open.** Start nothing; use the open page through `node tools/agent.ts`. If the page is not in the world as Paritydru, ask the controller.
  - **Never edit `src/` while a capture runs.** Tasks 1–4 are done and staged before Task 5.
  - **Never touch `.env` or credentials, and never print a password.** Database reads run inside the container with its own variable, as `tools/character-data.ts` l.29–30 does (`mysql -uroot -p"$MYSQL_ROOT_PASSWORD"` inside `docker exec … sh -c`), read-only (`select` only). Config values are read by key (S2b's `readConfig`), never by printing a file.
  - GM commands act on Paritydru, his bots and the units he spawns on the test account only.
  - Through the Bash tool, set `MSYS_NO_PATHCONV=1` for anything that types a leading `/` or `.`.
- **What S2b learned live, kept here** (night report "Capture issues, worked around"):
  - **Facing:** heals need none, and the tool never relies on `camera --face`. Placement goes through `.go xyz` with an orientation, as S2b's `goXyz`.
  - **Lost clicks:** members are targeted by `TargetUnit("raidN")` in Lua, never by `click-unit`. The NPCs are not targeted by the druid at all; the tool checks `UnitGUID('target')` after every targeting.
  - **Learned spells:** the setup checks every kit spell **and every premade talent and glyph** with `IsSpellKnown` and `.learn`s the missing ones. S2b's Valdris lacked 52286, and Paritydru lacks 65139 (below).
  - **Jitter:** the clock is measured per run (S2b's `ServerClock`; 24–88 ms in S2b). Every time tolerance is `MapUpdateInterval + jitter`, printed by the tests.
  - Casts go through `CastSpellByID`. The reference client casts at the current target: SpellApi.ts l.170 ignores a unit argument, so the target is set first.
  - `.aura`, `.unaura`, `.damage`, `.cooldown` and `.learn` act on the selection (CM l.651, l.722, l.3240–3270, l.1276–1302). The tool clears or sets the target before each one.
  - **No god mode** (S2b's header: it rewrites damage logs). Also **`.gm off`**: CombatManager.cpp l.68 refuses combat with a game master, so a GM's heals would give no threat.

---

## The character and the setup (read in the reference database for this plan, read-only)

**The character: Paritydru.** No druid needs to be made: S0 made him (night report "S0's parity check", `tools/parity-create.sh`).
- **Identity:** acore_characters `characters` guid 106, account 2 (WEBTEST, GM level 3), Night Elf (race 4) Druid, level 80. The engine's Khaonan is also a Night Elf (src/training/Looks.ts l.24).
- **Place:** map 1 at (10311, 832, 1326), zone 141 (Teldrassil).
- **Gear:** his 16 equipped items equal `GEAR["druid:healer"]` plus `JEWELRY["druid:healer"]` exactly (checked: none missing, none extra).
- **Talents and glyphs:** `character_spell` holds 25 of the premade's 26 talent spells and all 6 glyphs (`characters.json specs["druid:healer"]`). **Missing: 65139, Tree of Life.** Its only effect is LEARN_SPELL 33891 (characters.json), so no stat changes; the form comes from `.aura 33891` as in S0. The setup learns it for completeness (Task 5).
- **Kit:** the trained kit spells are not known. Only the talents Nature's Swiftness 17116 and Swiftmend 18562 are. Rejuvenation 48441, Regrowth 48443, Lifebloom 48451, Healing Touch 48378, Nourish 50464, Wild Growth 53251, Tranquility 48447, Innervate 29166, Barkskin 22812 and Remove Curse 2782 are `.learn`ed by the setup, as S2b's setup did for Valdris.
- **Sheet:** the S0 fixture `tests/fixtures/sheets/druid-healer.json` was read on 22 Nov (mana 22 461, healing 2 419, spell crit 19.18). S3a changed the sheet (Living Spirit, Intensity, the items), so Task 5 reads it again **before** any bot joins, because bots buff.

**The raid: mod-wotlk-training's `.mgt raid heal` (MGT l.768–834).** It is the simplest faithful setup:
- **The command:** one command, already used by the training panel. It works outside Icecrown, but summons bots only there (l.719), so the tool summons them itself.
- **The composition** (Composition, l.594–611): the trainee plus nine bots, all level 80 in epic gear with their specs. Two tanks (warrior and paladin, prot), one healer (priest, holy) and six damage dealers (mage, hunter, rogue, warlock, death knight, balance druid). Ten players is two groups of five.
- **The groups:** the tool arranges them with the reference client's `SetRaidSubgroup` (src/world/GroupApi.ts l.230; Group.ts l.618) and reads them with `GetRaidRosterInfo`. Group 1: Paritydru, the warrior, paladin, priest and mage. Group 2: hunter, rogue, warlock, death knight and druid.
- **Passive bots.** The bots are made inert with mod-playerbots' own `passive` strategy (PB Ai/Base/Strategy/PassiveStrategy.cpp; PB Bot/Engine/PassiveMultiplier.cpp l.13–31). It allows only follow, stay and chat actions, so they neither heal nor attack nor buff. The tool whispers each bot `co +passive`, `nc +passive` and `stay`.
- **The tank stays active** [Fable]. The warrior keeps his combat strategies and tanks the two NPCs. The others are passive. Before they go passive the bots have buffed, so the tool runs `.unaura all` on each passive bot (CM l.722) and puts Paritydru's own buff list back (S2b's `Buffs`), removing any stray buff one by one.
- **No Vigilance on Paritydru** [Fable]. The tank strategy casts Vigilance 50720 (PB TankWarriorStrategy.cpp l.128–130, `vigilance` at ACTION_HIGH + 7), which sends 10 % of its holder's threat to the warrior (spell_warrior.cpp l.720 on, 59665). On Paritydru it would change every threat value. The setup turns it off with `.unlearn 50720` on the warrior (the selection, a bot account) and removes any 50720 aura already on a member. If a 50720 aura still lands on Paritydru, the capture stops.
- **The warrior is not cleaned** and keeps buffing (shouts). His auras and every aura on Paritydru are read from the log for the whole capture; the view checks them (Task 9).
- **The place:** GM Island (`acore_world.game_tele` 424, map 1 at 16226, 16257): flat, quiet, no guards to fight the NPCs. Teldrassil near Darnassus is not used.

**The hurt members.** `.damage N` from Paritydru at the selected member (CM l.3240–3270):
- `Unit::DealDamage` runs with `skipCombat` true (l.3264; U l.990–1015), so nobody enters combat and nothing procs;
- the server sends Paritydru an SMSG_ATTACKERSTATEUPDATE with the amount for any other target (l.3266–3267), an exact log of the damage;
- a player target needs lower security than Paritydru (l.3249–3251): bot accounts have none.

Each round the tool sets every member to its share of the pattern (Task 4, `hurtPlan`). The shares are distinct, so Wild Growth's health-percent sort (D l.1216–1217) has no ties. At least seven members are hurt, so its six (with the glyph) are a real choice.

**The enemies: two NPCs 32854** (Unkillable Test Dummy 83 Warrior, as S2b: level 83, rank 0, no script, about 290 damage a swing before armour). They are spawned with `.npc add temp` (cs_npc.cpp l.1309–1318) right at the stack, at Paritydru's spot, because the warrior has `stay` and does not walk to them [Fable]. The warrior bot attacks both and holds them where they stand.
- **The healing threat split:** a heal on the warrior goes half to each NPC (TM l.772–798, ForwardThreatForAssistingMe). A heal on a passive member, who is on no threat list, gives none. Healing the tank also puts Paritydru on both lists and in their combat (S l.3180–3184: InheritCombatStatesFrom and a 0 forward).
- **Not dummies:** Heroic Training Dummies end each attacker's combat 5 s after its last direct damage (npcs_special.cpp l.310–352), and a healer never damages them.
- **Uncertain:** that the warrior bot takes both NPCs and keeps them (Task 6 probes it, Step 3 has the fallbacks).

**What the server sends the healer (each task confirms its part):**

| What | Writer | Fields |
| --- | --- | --- |
| a heal | SMSG_SPELLHEALLOG, `Unit::SendHealSpellLog` U l.8152–8167, SendMessageToSet: every nearby player gets it | packed target, packed caster, spell, heal (whole), overheal, absorb, crit (decoder exists) |
| a HoT tick, Innervate's tick | SMSG_PERIODICAURALOG, `Unit::SendPeriodicAuraLog` U l.6628–6674 | aura type 8: heal, overheal, absorb, crit; type 24: power, amount (decoder exists) |
| an energize (Lifebloom's mana back 64372, Revitalize) | SMSG_SPELLENERGIZELOG, U l.8188–8192, sent from `EnergizeBySpell` before ModifyPower (U l.8196–8206) | decoder exists |
| a power value | SMSG_POWER_UPDATE, `Unit::SetPower` U l.12107–12131 | sent at each cost and energize (ModifyPower). Mana's regeneration sends it only when the 2 s counter is due, or at 0 or full (P l.2022–2025); otherwise only the update field changes (`UpdateUInt32Value`, l.2025) |
| health at every change; mana at 2 s and at spends | SMSG_UPDATE_OBJECT or SMSG_COMPRESSED_UPDATE_OBJECT, values blocks, at the end of a map update that changed a field (Map::SendObjectUpdates, Map.cpp l.1730). The mana regeneration between its 2 s packets uses `UpdateUInt32Value` (P l.2025) and is not seen | UNIT_FIELD_HEALTH 0x18, POWER1 0x19, MAXHEALTH 0x20, MAXPOWER1 0x21 (UpdateFields.h l.96–97, l.104–105); parser: src/net/UpdateObject.ts `parseUpdateObject` |
| the cost | SMSG_SPELL_START and SMSG_SPELL_GO with CAST_FLAG_POWER_LEFT_SELF for a player's spell with a power cost (S l.4986–5001) | the power left: at the start before the cost (S l.4950–4951), at the go after TakePower (l.5052–5053; `_cast` takes the power at l.4072 before SendSpellGo at l.4093) |
| threat | SMSG_HIGHEST_THREAT_UPDATE or SMSG_THREAT_UPDATE, `ThreatManager::SendThreatListToClients` TM l.888–906, from UpdateVictim (l.627–637) on the 1 s timer (l.235–246; THREAT_UPDATE_INTERVAL ThreatManager.h l.94) when the list changed (`_needClientUpdate`, l.50–60) | packed owner, [packed new highest], u32 count, per available reference packed victim and `uint32(threat × 100)` |
| a threat entry gone, all gone | SMSG_THREAT_REMOVE TM l.880–886, SMSG_THREAT_CLEAR l.873–878 | owner, victim; owner |
| auras, HoTs, stacks | SMSG_AURA_UPDATE (decoder exists): stacks (Lifebloom's 1–3), duration on every refresh, the caster's packed GUID when it is not the holder (SA l.189–221) | — |

---

## File structure

| File | Responsibility |
| --- | --- |
| `tools/parity-spells-decode.ts` (modify) | `decodeThreatUpdate`, `decodeHighestThreatUpdate`, `decodeThreatRemove`, `decodeThreatClear`, `decodeUpdateValues` |
| `tests/parity-spells-decode.test.ts` (modify) | their tests, and druid-shaped tests of the existing heal, periodic, energize, power, start/go power and aura decoders |
| `src/browser/Automation.ts` (modify) | the packet log keeps update objects whole (64 KiB) |
| `tools/parity-drive.ts` (modify) | `readConfig(keys)` taken out of `tools/parity-dk.ts`, unchanged in behaviour |
| `tools/parity-dk.ts` (modify) | uses `readConfig` from the drive |
| `tools/parity-druid.ts` (create) | `setup`, `probe`, `config`, `raid`, `mana`, `done`: Paritydru's drive and fixtures |
| `tests/parity-druid.test.ts` (create) | the tool's pure parts: the hurt plan, the round program, the group layout, the update-object guard |
| `tests/fixtures/spells/paritydru-raid.json`, `paritydru-mana.json` (create, by the tool) | the captures |
| `tests/fixtures/sheets/druid-healer.json` (maybe modify, by `parity-character.ts read`) | the sheet re-read |
| `tests/parity-druid-view.ts` (create) | the engine's view and replay of the captures |
| `tests/parity-druid-view.test.ts` (create) | the replay against the engine's runner |
| `tests/engine-druid-parity.test.ts` (create) | the exact comparisons |
| `tests/engine-druid-parity-stats.test.ts` (create) | the coarse statistics |
| `tools/parity-mutants.ts`, `tests/parity-mutants.test.ts` (modify) | the druid's mutants, a suite per class |
| `src/engine/character/specs.ts`, `tools/character-data.ts` (modify only if Task 6 finds a member aura without a record) | `REFERENCE_SPELLS` grows by that aura |

---

### Task 1: The decoders

**Files:**
- Modify: `tools/parity-spells-decode.ts`
- Test: `tests/parity-spells-decode.test.ts`

- [ ] **Step 1: Read the writers**

Confirm each row of the table above in the source, and note three things.
- **The threat count:** `SendThreatListToClients` (TM l.888–906) writes a placeholder and puts the count later. Only references with `IsAvailable()` are written (l.898–899), and the value is `uint32(ref->GetThreat() * 100)`: a float times an int, truncated. Read `ThreatReference::GetThreat` (ThreatManager.h) for the temp modifier and taunt state, and write in the decoder comment what the value contains.
- **A values block** (Object.cpp BuildValuesUpdate): a u8 block count, the mask, and one u32 per set bit. `parseUpdateObject` (src/net/UpdateObject.ts l.151–181) reads this already; the decoder only picks fields.
- **SMSG_COMPRESSED_UPDATE_OBJECT** is the plain size (u32) followed by a zlib stream (UpdateObject.ts l.183–190). In Node, use `zlib.inflateSync`.

- [ ] **Step 2: Write the failing tests**

Add to `tests/parity-spells-decode.test.ts` (its `packed`, `u32`, `u64`, `hex`, `u8`, `f32` helpers exist from S2b):

```ts
import { deflateSync } from "node:zlib";
const DRUID = 0x000000000000006an, TANK = 0x0000000000000101n, MOB = 0xf130008056000042n, MOB2 = 0xf130008056000043n;

test("SMSG_HIGHEST_THREAT_UPDATE and SMSG_THREAT_UPDATE: threat × 100 per available victim (TM l.888–906)", () => {
  const highest = [...packed(MOB), ...packed(TANK), ...u32(2), ...packed(TANK), ...u32(1_234_567), ...packed(DRUID), ...u32(41_250)];
  assert.deepEqual(decodeHighestThreatUpdate(hex(highest)), { unit: MOB, highest: TANK, entries: [{ victim: TANK, threat: 1_234_567 }, { victim: DRUID, threat: 41_250 }] });
  const plain = [...packed(MOB2), ...u32(1), ...packed(DRUID), ...u32(500)];
  assert.deepEqual(decodeThreatUpdate(hex(plain)), { unit: MOB2, highest: null, entries: [{ victim: DRUID, threat: 500 }] });
});

test("SMSG_THREAT_REMOVE and SMSG_THREAT_CLEAR (TM l.873–886)", () => {
  assert.deepEqual(decodeThreatRemove(hex([...packed(MOB), ...packed(DRUID)])), { unit: MOB, victim: DRUID });
  assert.deepEqual(decodeThreatClear(hex(packed(MOB))), { unit: MOB });
});

/** A values block of one unit (BuildValuesUpdate): type 0, packed GUID, mask block count, mask, values in field order. */
function valuesBlock(guid: bigint, fields: Record<number, number>): number[] {
  const top = Math.max(...Object.keys(fields).map(Number));
  const blocks = Math.floor(top / 32) + 1, mask = new Array<number>(blocks).fill(0);
  for (const k of Object.keys(fields).map(Number)) mask[Math.floor(k / 32)]! |= 1 << (k % 32);
  return [0, ...packed(guid), blocks, ...mask.flatMap((m) => u32(m >>> 0)),
    ...Object.keys(fields).map(Number).sort((a, b) => a - b).flatMap((k) => u32(fields[k]!))];
}

test("SMSG_UPDATE_OBJECT values: health, maximum and mana of the capture's units only (UpdateFields.h l.96–105)", () => {
  const payload = [...u32(2), ...valuesBlock(TANK, { 0x18: 21_000, 0x20: 40_000 }), ...valuesBlock(0x0000000000000999n, { 0x18: 5 })];
  assert.deepEqual(decodeUpdateValues(hex(payload), false, new Set([DRUID, TANK])), { units: [{ guid: TANK, health: 21_000, maxHealth: 40_000 }] });
});

test("SMSG_COMPRESSED_UPDATE_OBJECT: the plain size, then zlib (UpdateObject.ts l.183–190)", () => {
  const plain = Uint8Array.from([...u32(1), ...valuesBlock(DRUID, { 0x19: 15_000 })]);
  const payload = [...u32(plain.byteLength), ...deflateSync(plain)];
  assert.deepEqual(decodeUpdateValues(hex(payload), true, new Set([DRUID])), { units: [{ guid: DRUID, mana: 15_000 }] });
  assert.throws(() => decodeUpdateValues(hex([...u32(plain.byteLength + 1), ...deflateSync(plain)]), true, new Set([DRUID])), /inflated to/);
});

test("the heal decoders on druid packets: a Regrowth crit with overheal, a Lifebloom tick, Innervate's tick, the bloom's mana", () => {
  assert.deepEqual(decodeSpellHealLog(hex([...packed(TANK), ...packed(DRUID), ...u32(48443), ...u32(9000), ...u32(1200), ...u32(0), 1, 0])),
    { target: TANK, caster: DRUID, spell: 48443, heal: 9000, overheal: 1200, absorbed: 0, crit: true });
  assert.deepEqual(decodePeriodicAuraLog(hex([...packed(TANK), ...packed(DRUID), ...u32(48451), ...u32(1), ...u32(8), ...u32(1500), ...u32(0), ...u32(0), 0])).entry,
    { kind: "heal", aura: 8, heal: 1500, overheal: 0, absorbed: 0, crit: false });
  assert.deepEqual(decodePeriodicAuraLog(hex([...packed(DRUID), ...packed(DRUID), ...u32(29166), ...u32(1), ...u32(24), ...u32(0), ...u32(786)])).entry,
    { kind: "energize", aura: 24, power: 0, amount: 786 });
  assert.deepEqual(decodeSpellEnergizeLog(hex([...packed(DRUID), ...packed(DRUID), ...u32(64372), ...u32(0), ...u32(279)])),
    { target: DRUID, caster: DRUID, spell: 64372, power: 0, amount: 279 });
});

test("SMSG_AURA_UPDATE: Lifebloom at 3 stacks on the tank, the druid as caster (SA l.189–221)", () => {
  const flags = 0x01 | 0x02 | 0x20; // effect 0 and 1, AFLAG_DURATION; not AFLAG_CASTER: the caster is written
  const bytes = [...packed(TANK), 7, ...u32(48451), flags, 80, 3, ...packed(DRUID), ...u32(9000), ...u32(8820)];
  assert.deepEqual(decodeAuraUpdate(hex(bytes)).auras, [{ slot: 7, spell: 48451, flags, level: 80, stacks: 3, caster: DRUID, maxDuration: 9000, duration: 8820 }]);
});

test("SMSG_SPELL_START and SMSG_SPELL_GO carry the mana left (CAST_FLAG_POWER_LEFT_SELF, S l.4950–4951, l.5052–5053)", () => {
  const start = [...packed(DRUID), ...packed(DRUID), 1, ...u32(48441), ...u32(0x2 | 0x800), ...u32(0), ...u32(0x2), ...packed(TANK), ...u32(18_000)];
  assert.equal(decodeSpellStart(hex(start)).power, 18_000);
});
```

The flag constants in the aura test (AFLAG effect bits 0x01, 0x02, duration 0x20) and the SPELL_START flags (CAST_FLAG_UNKNOWN_2 0x2, POWER_LEFT_SELF 0x800) follow SpellAuraDefines.h l.30–34 and Spell.h l.55–87. Correct them to Step 1's reading.

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/parity-spells-decode.test.ts`
Expected: the threat and update-value tests FAIL (the functions are missing). The decoders that already exist pass, unless Step 1 found a field wrong; if one fails, that is a finding: fix the decoder after its writer and report it.

- [ ] **Step 4: Write the decoders**

In `tools/parity-spells-decode.ts`, add the stage S3b lines to the header comment, then:

```ts
import { inflateSync } from "node:zlib";
import { parseUpdateObject } from "../src/net/UpdateObject.ts";

/** SMSG_THREAT_UPDATE and SMSG_HIGHEST_THREAT_UPDATE (ThreatManager::SendThreatListToClients, Combat/ThreatManager.cpp l.888–906). */
export function decodeThreatUpdate(hex: string, highest = false): { unit: bigint; highest: bigint | null; entries: { victim: bigint; threat: number }[] } {
  const r = reader(hex);
  const unit = r.packedGuid(); // l.891: the creature whose list it is
  const top = highest ? r.packedGuid() : null; // l.892–893: the new highest
  const entries = Array.from({ length: r.u32() }, () => ({ victim: r.packedGuid(), threat: r.u32() })); // l.894–904: uint32(threat × 100)
  return finish(r, { unit, highest: top, entries });
}
export const decodeHighestThreatUpdate = (hex: string) => decodeThreatUpdate(hex, true);
/** SMSG_THREAT_REMOVE (TM l.880–886). */
export function decodeThreatRemove(hex: string): { unit: bigint; victim: bigint } {
  const r = reader(hex);
  return finish(r, { unit: r.packedGuid(), victim: r.packedGuid() });
}
/** SMSG_THREAT_CLEAR (TM l.873–878). */
export function decodeThreatClear(hex: string): { unit: bigint } {
  const r = reader(hex);
  return finish(r, { unit: r.packedGuid() });
}

/** UpdateFields.h l.96–97, l.104–105 (OBJECT_END 0x6 + 0x12, 0x13, 0x1A, 0x1B). */
export const UNIT_FIELD = { health: 0x18, power1: 0x19, maxHealth: 0x20, maxPower1: 0x21 } as const;
export interface UnitValues { guid: bigint; health?: number; maxHealth?: number; mana?: number; maxMana?: number }

/**
 * The health, maximum health, mana and maximum mana that SMSG_UPDATE_OBJECT (or its zlib form) sets for `guids` (values and
 * create blocks, Object.cpp BuildValuesUpdate; parsed by the reference client's own parser, src/net/UpdateObject.ts). Mana is
 * POWER1 (power 0): the druid's; another class's POWER1 is read too and ignored by the view.
 */
export function decodeUpdateValues(hex: string, compressed: boolean, guids: ReadonlySet<bigint>): { units: UnitValues[] } {
  let bytes = Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16));
  if (compressed) {
    const size = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
    bytes = new Uint8Array(inflateSync(bytes.subarray(4)));
    if (bytes.byteLength !== size) throw new Error(`SMSG_COMPRESSED_UPDATE_OBJECT inflated to ${bytes.byteLength} bytes, not ${size}`);
  }
  const units: UnitValues[] = [];
  for (const block of parseUpdateObject(bytes)) {
    if (!block.values || !guids.has(block.guid)) continue;
    const v = block.values, u: UnitValues = { guid: block.guid };
    if (v.has(UNIT_FIELD.health)) u.health = v.get(UNIT_FIELD.health)!;
    if (v.has(UNIT_FIELD.maxHealth)) u.maxHealth = v.get(UNIT_FIELD.maxHealth)!;
    if (v.has(UNIT_FIELD.power1)) u.mana = v.get(UNIT_FIELD.power1)!;
    if (v.has(UNIT_FIELD.maxPower1)) u.maxMana = v.get(UNIT_FIELD.maxPower1)!;
    if (Object.keys(u).length > 1) units.push(u);
  }
  return { units };
}
```

- [ ] **Step 5: Run the tests**

Run: `node --test tests/parity-spells-decode.test.ts tests/parity-spells.test.ts tests/parity-dk.test.ts`
Expected: all PASS.

- [ ] **Step 6: Stage**

`git add tools/parity-spells-decode.ts tests/parity-spells-decode.test.ts`

---

### Task 2: The packet log keeps update objects whole; the shared config reader

The page's packet log cuts every payload at 4096 bytes (src/browser/Automation.ts l.155–157). `parity-drive.ts kept()` refuses a cut payload of a kept opcode (a lost packet is an error, never a gap), so update objects bigger than 4 KiB would stop the capture. Those are create blocks when bots log in or are summoned. Steady-state value updates are small.

**Files:**
- Modify: `src/browser/Automation.ts`, `tools/parity-drive.ts`, `tools/parity-dk.ts`

- [ ] **Step 1: The cut by opcode**

In `src/browser/Automation.ts` `attachSession`:

```ts
/** Payload bytes the packet log keeps: update objects whole up to 64 KiB (the parity tools read every unit's health and mana from them), others 4 KiB. */
const KEEP = (name: string) => (name === "SMSG_UPDATE_OBJECT" || name === "SMSG_COMPRESSED_UPDATE_OBJECT" ? 65_536 : 4096);
    session.packetObservers.add((dir, opcode, payload) => {
      const name = opcodeName(opcode);
      this.packets.push({ dir, opcode: name, size: payload.byteLength,
        hex: [...payload.subarray(0, KEEP(name))].map((byte) => byte.toString(16).padStart(2, "0")).join("") });
    });
```

Update the comment on `PACKET_LOG` in `tools/parity-drive.ts` (l.65) to name both limits.

- [ ] **Step 2: `readConfig` into the drive**

Move `readConfig` and its `CONTAINER`/`DIST` constants from `tools/parity-dk.ts` (l.627–650) into `tools/parity-drive.ts` as `readConfig(keys: Record<string, string>)`, unchanged otherwise (key-anchored grep, AC_ environment override first, the `.dist` default). `parity-dk.ts` calls it with its `CONFIG_KEYS`.

- [ ] **Step 3: Check**

Run: `node --test tests/parity-dk.test.ts tests/parity-spells.test.ts`, `npx tsc --noEmit -p .`, `npm test`, `node tools/golden.ts`.
Expected: all pass, `all 36 runs identical`.

- [ ] **Step 4: Stage**

`git add src/browser/Automation.ts tools/parity-drive.ts tools/parity-dk.ts`

---

### Task 3: The tool's pure parts

**Files:**
- Create: `tools/parity-druid.ts` (its head and pure parts here; the live parts in Task 4)
- Test: `tests/parity-druid.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/parity-druid.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUPS, hurtPlan, nextRound, nourishWith, ROUND_KINDS, SPELL, type Member } from "../tools/parity-druid.ts";

const members: Member[] = [
  { name: "Paritydru", unit: "player", group: 1, role: "druid" },
  { name: "W", unit: "raid2", group: 1, role: "tank" }, { name: "Pa", unit: "raid3", group: 1, role: "other" },
  { name: "Pr", unit: "raid4", group: 1, role: "other" }, { name: "M", unit: "raid5", group: 1, role: "other" },
  { name: "H", unit: "raid6", group: 2, role: "other" }, { name: "R", unit: "raid7", group: 2, role: "other" },
  { name: "Wl", unit: "raid8", group: 2, role: "other" }, { name: "D", unit: "raid9", group: 2, role: "other" },
  { name: "B", unit: "raid10", group: 2, role: "other" },
];

test("the hurt plan: distinct health shares, at least seven hurt, both groups, the druid untouched", () => {
  const plan = hurtPlan(members, 0);
  const shares = plan.map((p) => p.share);
  assert.equal(new Set(shares).size, shares.length, "no two members at the same share (D l.1216: a stable sort, no ties)");
  assert.ok(plan.length >= 7);
  assert.ok(plan.some((p) => p.group === 1) && plan.some((p) => p.group === 2));
  assert.ok(!plan.some((p) => p.unit === "player"));
  assert.ok(shares.every((s) => s >= 0.25 && s <= 0.9));
});

test("the hurt plan turns from round to round, so each member is sometimes among Wild Growth's six and sometimes not", () => {
  const lowest = (r: number) => new Set(hurtPlan(members, r).sort((a, b) => a.share - b.share).slice(0, 6).map((p) => p.unit));
  const all = new Set<string>();
  for (let r = 0; r < 9; r++) for (const u of lowest(r)) all.add(u);
  assert.equal(all.size, 9);
});

test("each round has its Lifebloom stack count and its kind; three rounds cover 1, 2 and 3 stacks", () => {
  assert.deepEqual([0, 1, 2].map((r) => nextRound(r).lifeblooms).sort(), [1, 2, 3]);
  assert.ok(ROUND_KINDS.every((k) => [0, 1, 2, 3, 4, 5].some((r) => nextRound(r).kind === k)));
});

test("each round's casts: Nourish with 0 to 4 of the druid's HoTs over three rounds, Wild Growth at a group-2 member, Tranquility", () => {
  const counts = new Set<number>();
  for (let r = 0; r < 3; r++) for (const n of nextRound(r).nourishHots) counts.add(n);
  assert.deepEqual([...counts].sort(), [0, 1, 2, 3, 4]);
  assert.ok([0, 1, 2, 3].every((r) => nextRound(r).casts.some((c) => c.spell === SPELL.wildGrowth && c.at === "group2")));
  assert.ok([0, 1, 2, 3].every((r) => nextRound(r).casts.some((c) => c.spell === SPELL.tranquility)));
});

test("Nourish's preparations: 3 and 4 HoTs only on the tank, the only Lifebloom holder; 0 first in its round, on a bare member", () => {
  assert.deepEqual(nourishWith(4).map((c) => [c.spell, c.at]), [[SPELL.rejuvenation, "tank"], [SPELL.regrowth, "tank"], [SPELL.wildGrowth, "tank"], [SPELL.nourish, "tank"]]);
  assert.deepEqual(nourishWith(3).map((c) => c.at), ["tank", "tank", "tank"]);
  assert.deepEqual(nourishWith(0), [{ spell: SPELL.nourish, at: "bare" }]);
  for (let r = 0; r < 3; r++) {
    const casts = nextRound(r).casts;
    const firstNourish = casts.findIndex((c) => c.spell === SPELL.nourish);
    // The round's Lifeblooms come first, so a 3- or 4-HoT Nourish finds Lifebloom on the tank (9 s).
    assert.ok(casts.slice(0, firstNourish).every((c) => c.spell !== SPELL.wildGrowth || c.at === "tank"));
  }
});

test("in the 4-HoT round the tank has the lowest share, so Wild Growth at him takes him (D l.1216–1217)", () => {
  const r = [0, 1, 2].find((x) => nextRound(x).nourishHots.includes(4))!;
  const plan = hurtPlan(members, r);
  assert.equal(plan.reduce((a, b) => (b.share < a.share ? b : a)).unit, "raid2");
});

test("every round has a direct heal on the tank, for Living Seed's blooms (only the NPCs' swings proc them)", () => {
  for (let r = 0; r < 6; r++) assert.ok(nextRound(r).casts.some((c) => c.spell === SPELL.healingTouch && c.at === "tank"));
});

test("the groups the tool arranges (GROUPS): the druid, the tank and three others in 1; five in 2", () => {
  assert.deepEqual(GROUPS, { 1: ["druid", "warrior", "paladin", "priest", "mage"], 2: ["hunter", "rogue", "warlock", "deathknight", "druid"] });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/parity-druid.test.ts`
Expected: FAIL (no `tools/parity-druid.ts`).

- [ ] **Step 3: Write the head and the pure parts**

Create `tools/parity-druid.ts`:

```ts
// The Restoration Druid's check against the AzerothCore reference server (stage S3b, docs/superpowers/specs/2026-11-25-resto-druid-s3-design.md
// "S3b"): Paritydru heals a raid of player bots (mod-wotlk-training's `.mgt raid heal`, made passive with mod-playerbots' `passive`
// strategy, the warrior bot tanking two NPCs 32854) through the reference client's real cast path (TargetUnit, CastSpellByID), and the
// tool stores the server's packets, decoded (tools/parity-spells-decode.ts), each with its time on the server's clock (tools/parity-dk.ts
// ServerClock).
//   bash tools/parity-login.sh Paritydru
//   node tools/parity-druid.ts setup        .gm off, .cheat god off, learn the kit, GM Island, the raid, passive bots, groups, buffs, NPCs
//   node tools/parity-druid.ts probe        one round: do the packets decode, does the clock hold, does the tank hold both NPCs?
//   node tools/parity-druid.ts config       the server's rates and update interval, by key
//   node tools/parity-druid.ts raid [--minutes 18]    the raid capture (resumable) → paritydru-raid.json
//   node tools/parity-druid.ts mana [--minutes 12]    the mana capture (resumable) → paritydru-mana.json
//   node tools/parity-druid.ts done         the NPCs go, the bots leave, .gm and the buffs as they were
// One browser tab, in the world as Paritydru (GM level 3), with the preview servers gateway (--test-login --agent) and web. Everything
// goes through `node tools/agent.ts` (tools/parity-drive.ts); this tool reads no configuration file or credentials (`config` greps
// single keys, parity-drive.ts readConfig).

export const SPELL = {
  rejuvenation: 48441, regrowth: 48443, lifebloom: 48451, healingTouch: 48378, nourish: 50464, swiftmend: 18562,
  wildGrowth: 53251, tranquility: 48447, naturesSwiftness: 17116, innervate: 29166, barkskin: 22812, removeCurse: 2782,
} as const;
/** Spells the logs name that the program does not cast (characters.json; D = spell_druid.cpp). */
export const LOGGED = { lifebloomBloom: 33778, lifebloomMana: 64372, livingSeed: 48504, livingSeedBloom: 48503, clearcasting: 16870 /* Task 4 Step 1 confirms each */ } as const;
export const TREE = { form: 33891, aura: 34123, talent: 65139 } as const;
export const NPC_ENTRY = 32854;
/** The members' roles in the tool: the druid, the tank (the warrior bot, the NPCs' target), the passive others. */
export type Role = "druid" | "tank" | "other";
export interface Member { name: string; unit: string; group: 1 | 2; role: Role }
/** The raid's groups by class (MGT Composition l.594–611 with the trainee as the healer): the druid's own group holds the tank. */
export const GROUPS = { 1: ["druid", "warrior", "paladin", "priest", "mage"], 2: ["hunter", "rogue", "warlock", "deathknight", "druid"] } as const;
/** The shares of maximum health the hurt plan uses, distinct, turned by one place each round. */
const SHARES = [0.3, 0.38, 0.46, 0.54, 0.62, 0.7, 0.78, 0.86, 0.9] as const;

export type RoundKind = "plain" | "swiftness" | "barkskin";
export const ROUND_KINDS: readonly RoundKind[] = ["plain", "swiftness", "barkskin"];
/**
 * Where a cast goes. In one round each name is one member: `group1` a fixed non-tank member of group 1, `group2` a fixed member of
 * group 2, `bare` a member holding none of the druid's HoTs (read in the page's auras just before), `lowest` the lowest health share.
 */
export type At = "tank" | "group1" | "group2" | "lowest" | "bare" | "self";
export interface Cast { spell: number; at: At }
/** The two Nourishes of a round, by round mod 3: how many of the druid's HoTs each target holds. 0 always first (a bare member). */
const NOURISH_PAIRS: readonly (readonly (0 | 1 | 2 | 3 | 4)[])[] = [[0, 2], [1, 3], [0, 4]];

/**
 * The casts that give a Nourish target `count` of the druid's PERIODIC_HEAL effects, then the Nourish (its glyph's +6 % each, D
 * l.2048–2060; a Lifebloom of any stacks is one effect). Lifebloom sits only on the tank, so 3 and 4 are the tank's: the round's
 * Lifeblooms come first and last 9 s (Nature's Splendor 57865). For 4, Wild Growth is cast at the tank, who has the lowest share in
 * that round (hurtPlan), so that its health-percent sort keeps him (D l.1216–1217). A target that holds more than `count` when its
 * Nourish comes (a HoT of the round before) is cast at anyway; the tool records the count it saw (Task 10e counts the logged ones).
 */
export function nourishWith(count: 0 | 1 | 2 | 3 | 4): Cast[] {
  switch (count) {
    case 0: return [{ spell: SPELL.nourish, at: "bare" }];
    case 1: return [{ spell: SPELL.rejuvenation, at: "group2" }, { spell: SPELL.nourish, at: "group2" }];
    case 2: return [{ spell: SPELL.rejuvenation, at: "group1" }, { spell: SPELL.regrowth, at: "group1" }, { spell: SPELL.nourish, at: "group1" }];
    case 3: return [{ spell: SPELL.rejuvenation, at: "tank" }, { spell: SPELL.regrowth, at: "tank" }, { spell: SPELL.nourish, at: "tank" }];
    case 4: return [{ spell: SPELL.rejuvenation, at: "tank" }, { spell: SPELL.regrowth, at: "tank" }, { spell: SPELL.wildGrowth, at: "tank" }, { spell: SPELL.nourish, at: "tank" }];
  }
}

/**
 * Every member but the druid at a distinct share of its maximum, the shares turned by `round` places (so Wild Growth's six change);
 * in the round whose Nourish needs 4 HoTs the tank takes the lowest share and the others the rest, still distinct.
 */
export function hurtPlan(members: readonly Member[], round: number): { unit: string; group: 1 | 2; share: number }[] {
  const others = members.filter((m) => m.role !== "druid");
  const tankLowest = nextRound(round).nourishHots.includes(4);
  if (!tankLowest) return others.map((m, i) => ({ unit: m.unit, group: m.group, share: SHARES[(i + round) % others.length]! }));
  const rest = others.filter((m) => m.role !== "tank");
  return others.map((m) => m.role === "tank"
    ? { unit: m.unit, group: m.group, share: SHARES[0] }
    : { unit: m.unit, group: m.group, share: SHARES[1 + ((rest.indexOf(m) + round) % rest.length)]! });
}

/**
 * One round's program, fixed by its number:
 * - Lifebloom on the tank 1, 2 or 3 times (by round mod 3), then left to bloom; nothing recasts it;
 * - the round's two Nourishes with their preparations (nourishWith);
 * - at the group-1 member: Rejuvenation and Regrowth (unless a 2-HoT Nourish put them there), then Swiftmend (with the glyph nothing is
 *   consumed, SE l.1633–1635);
 * - Wild Growth at the group-2 member (its six lowest across the raid, D l.1209–1220);
 * - Healing Touch at the tank: a direct heal on the only member the NPCs hit, so its crits' Living Seeds bloom (`.damage` procs
 *   nothing, CM l.3264);
 * - Healing Touch at the lowest member; Nature's Swiftness before it in "swiftness" rounds;
 * - Barkskin in "barkskin" rounds (it changes no heal; its cast and cost are compared);
 * - Tranquility (its cooldown cleared by `.cooldown 48447`, CM l.1276–1302), whose ticks heal group 1 only.
 */
export function nextRound(round: number): { kind: RoundKind; lifeblooms: 1 | 2 | 3; nourishHots: readonly (0 | 1 | 2 | 3 | 4)[]; casts: Cast[] } {
  const kind = ROUND_KINDS[round % ROUND_KINDS.length]!;
  const lifeblooms = ((round % 3) + 1) as 1 | 2 | 3;
  const nourishHots = NOURISH_PAIRS[round % 3]!;
  const casts: Cast[] = [
    ...Array.from({ length: lifeblooms }, (): Cast => ({ spell: SPELL.lifebloom, at: "tank" })),
    ...nourishHots.flatMap((n) => nourishWith(n)),
    ...(nourishHots.includes(2) ? [] : [{ spell: SPELL.rejuvenation, at: "group1" }, { spell: SPELL.regrowth, at: "group1" }] as Cast[]),
    { spell: SPELL.swiftmend, at: "group1" },
    { spell: SPELL.wildGrowth, at: "group2" },
    { spell: SPELL.healingTouch, at: "tank" },
    ...(kind === "swiftness" ? [{ spell: SPELL.naturesSwiftness, at: "self" }] as Cast[] : []),
    { spell: SPELL.healingTouch, at: "lowest" },
    ...(kind === "barkskin" ? [{ spell: SPELL.barkskin, at: "self" }] as Cast[] : []),
    { spell: SPELL.tranquility, at: "self" },
  ];
  return { kind, lifeblooms, nourishHots, casts };
}
```

Over three rounds the Nourish counts are 0, 2, 1, 3, 0 and 4: each of 0–4 at least once. A second Wild Growth in a round waits for its 6 s cooldown (the tool waits for `GetSpellCooldown`, not a fixed time).

- [ ] **Step 4: Run the tests, types**

Run: `node --test tests/parity-druid.test.ts`, `npx tsc --noEmit -p .`
Expected: PASS.

- [ ] **Step 5: Stage**

`git add tools/parity-druid.ts tests/parity-druid.test.ts`

---

### Task 4: The tool's live parts

**Files:**
- Modify: `tools/parity-druid.ts`

- [ ] **Step 1: Read what the program needs**

From `src/generated/characters.json`, read and write into `LOGGED` with their sources:
- Lifebloom's bloom heal and its mana spell (D l.653–702: 33778, 64372);
- Living Seed's aura and bloom (D l.722–733);
- Clearcasting (16870);
- Revitalize's energize spells (D l.1578–1603);
- the T10 4P Rejuvenation 70691;
- Echoes of Light 71610/71641 (Althor's Abacus);
- the relic's and the Coliseum trinket's buffs.

Also confirm, in the reference client, the calls the tool uses:
- `TargetUnit("raidN")` (WorldApi.ts l.953–957) sends the selection, so `.damage` lands on that member;
- `SetRaidSubgroup` and `GetRaidRosterInfo` (GroupApi.ts l.125–135, l.230);
- `SendChatMessage(text, "WHISPER", nil, name)` reaches a bot;
- `UnitHealth`, `UnitHealthMax` and `UnitPower('player', 0)` for the tool's own decisions. The tests never read these; they read the update objects.

- [ ] **Step 2: Write the live parts**

The parts, each reusing the drive (`agent`, `lua`, `say`, `waitFor`, `markPackets`, `timedPacketsOf`, `Buffs`, `freeCode`, `readConfig`) and S2b's exports (`ServerClock`, `stampClocks`, `decodeKept`, `jsonable`, `guidText` from `tools/parity-dk.ts`; `collectorFor`, `kitCheckFor`, `kitGaps` from `tools/parity-spells.ts`):

- **`setup`** (in this order):
  1. S1b2's collector; `ClearTarget()`; `.gm off`; `.cheat god off`.
  2. `.learn` every spell of `KITS["druid:healer"]`, `specs["druid:healer"].talents` and `.glyphs` that `IsSpellKnown` denies (65139 at least); then `kitCheckFor`, refusing on a gap.
  3. `.tele GMIsland`.
  4. `.mgt raid heal`, then wait until `GetNumRaidMembers() == 10` and all are online (up to 120 s). Whisper each bot `summon` (PB SummonAction; MGT l.709–716 does the same in the citadel). If one is still away after 20 s, use `.summon <name>` (CM l.931) and report it.
  5. Arrange the groups after `GROUPS` with `SetRaidSubgroup`; read them back.
  6. Whisper every bot but the warrior `co +passive`, `nc +passive` and `stay`; whisper the warrior `stay`.
  7. Vigilance off: `TargetUnit` of the warrior, `.unlearn 50720`, then `.unaura 50720` on every member that holds it (SMSG_AURA_UPDATE_ALL). Check that no member holds it.
  8. `.unaura all` on each passive bot (the selection by `TargetUnit`), then Paritydru's buffs: `Buffs` with `specOf("druid", "healer").self + RAID_BUFFS`, every other buff on him removed by `.unaura <id>`.
  9. The two NPCs at the stack: `.npc add temp 32854` twice at Paritydru's spot (the warrior has `stay` and must not walk), then `.go xyz` 2 yd aside so Paritydru does not stand inside them. Then whisper the warrior `attack` with each NPC as Paritydru's target in turn (PB's attack-my-target command), then `ClearTarget()`.
  10. Store the members (name, GUID, class, group, `Member.role`) and the NPC GUIDs in `ParityDruid` in the page's Lua.
- **`probe`:** one round of `nextRound(0)`. Print the decoded heal logs, periodic logs, the threat updates of both NPCs (do both list the warrior and, after the first tank heal, Paritydru?), the update values of every member, the clock's offset and jitter, and the members' distances from `agent.ts objects`.
- **`config`:** `readConfig` with `Rate.Mana`, `Rate.Health`, `MapUpdateInterval`, `MinWorldUpdateTime`, `SpellQueue.Enabled`, `SpellQueue.Window`.
- **`raid` (resumable, segments `round`, `noglyph`):**
  - **A round:** set the hurt plan (`.damage` each member to its share, from `UnitHealth`/`UnitHealthMax`; a share above the current health is skipped and noted, since `.damage` cannot heal); `.cooldown 48447` (and 17116 in "swiftness" rounds, 29166 never here); then the round's casts. Each cast: `TargetUnit` of its member, `CastSpellByID`, wait for `freeCode(SPELL.rejuvenation)`, then read the log.
  - **Every 5 s at least the log is read,** also while waiting. Health updates of ten members under two NPCs and heals come several times a second, and the log holds 3000 entries.
  - **A target's targeting** before each cast resolves the round's `At` names (Task 3) once per round; `bare` is read just before its Nourish (none of 48441, 48443, 48451, 53251 of Paritydru's on that member). Before each Nourish the tool records the count of Paritydru's HoTs on its target as the page shows them.
  - **The Lifebloom bloom wait:** the round does not end before its Lifebloom has bloomed (the aura update removing 48451 from the tank).
  - **The end:** rounds run until `--minutes` (default 18) are over **and** at least 5 Living Seed blooms (48503 heals) are in the capture. If the seeds are short, rounds go on for at most 5 more minutes; the count is reported either way.
  - **The `noglyph` segment at the end** [Fable]: `.unaura 54824` on Paritydru, then six Swiftmends at the group-1 member, each with `.cooldown 18562` before it:
    - three where Rejuvenation is the shorter: Rejuvenation, then Regrowth, then Swiftmend (18 s against 27 s left);
    - three where Regrowth is the shorter: Regrowth, 12 s later Rejuvenation, then Swiftmend (about 15 s against 18 s left);
    - the HoT the server consumed shows in the aura updates.
    Then `.aura 54824` back. The segment records the glyphs held, as the log shows them.
  - **The capture stops** if the tank dies, an NPC leaves combat, a member leaves 15 yd of the stack's middle (`objects`), or a 50720 Vigilance aura appears on Paritydru. It reports why; `--resume` goes on.
- **`mana` (resumable, segments `fight-rest`, `fight-fsr`, `fight-innervate`, `calm-rest`, `calm-fsr`, `caster`):**
  - **First the NPCs stay** and Paritydru is in their combat (one Rejuvenation on the tank).
  - **`*-rest`:** mana below its maximum (Healing Touch on hurt members until below 80 %), then 30 s without a cast.
  - **`*-fsr`:** one Rejuvenation, then 10 s without a cast, five times. The switch at 5 000 ms (U l.13330–13333) is not seen as a time: the mana shows only at the 2 s packets (P l.2022–2025), so the window that holds the switch is compared as an amount (Task 10j).
  - **`fight-innervate`:** mana below 50 %, `.cooldown 29166`, Innervate on himself, 10 s of ticks with no cast, then casts again.
  - **Then the NPCs go** (`.npc delete` with each selected; S2b's `done`) and `.combatstop` (CM l.3272). Paritydru waits until `UnitAffectingCombat('player')` is false, and the `calm-*` segments repeat the pattern.
  - **`caster`, about 3 minutes** [Fable]:
    1. wait until no HoT of Paritydru's is on any member (the aura updates), so that no HoT made in one form ticks in the other;
    2. `.unaura 33891`: the form goes, and with it 34123 on the raid, Master Shapeshifter's 48422, 5420 and Improved Tree of Life's armour and spell power;
    3. Rejuvenation, Regrowth, Nourish and Healing Touch on hurt members;
    4. wait again until all his HoTs have expired;
    5. `.aura 33891` back.
    The segment's buff list is not the tool's: the view reads Paritydru's auras from the log at each packet (48422, 34123 and the rest), and the fixture's `buffs` is only a record.
- **`done`:** the NPCs go, every bot gets `co -passive` and `nc -passive`, `.gm on` again if setup found it on.

**The fixture** (as S2b's `DkFixture`, with these differences):

```ts
export interface DruidPacket { seq: number; at: number; serverAt: number; opcode: string; d: unknown; run: number }
export type DruidSegmentKind = "round" | "noglyph" | "fight-rest" | "fight-fsr" | "fight-innervate" | "calm-rest" | "calm-fsr" | "caster";
export interface DruidSegment { kind: DruidSegmentKind; run: number; fromAt: number; toAt: number; from: number; to: number; buffs: number[]; round?: number; glyphs: number[] }
export interface DruidFixture {
  source: string; taken: string; commits: { azerothcore: string; playerbots: string; training: string };
  config: { manaRate: number; mapUpdateInterval: number; minWorldUpdateTime: number };
  player: string;
  members: { guid: string; name: string; cls: string; group: 1 | 2; role: Role }[];
  npcs: string[];
  /** Positions at each round's start (agent.ts objects: x, y, z), for the replay's ranges. */
  positions: { serverAt: number; at: Record<string, { x: number; y: number; z: number }> }[];
  clock: { offset: number; jitter: number }; clocks: { run: number; offset: number; jitter: number; driftPerHour: number }[];
  segments: DruidSegment[];
  /** The `.damage` amounts the tool sent (each also logged by the server as an SMSG_ATTACKERSTATEUPDATE to the druid, CM l.3266–3267). */
  damages: { serverAt: number; member: string; amount: number }[];
  refusals: { serverAt: number; spell: number; error: string }[];
  packets: DruidPacket[]; rows: unknown[];
  counts: { casts: number; heals: number; ticks: number; threatUpdates: number; updateValues: number; seeds: number; seedBlooms: number };
  /** Before each Nourish: the count of Paritydru's HoTs on its target as the page showed them (the test counts the logged ones). */
  nourishes: { serverAt: number; target: string; wanted: number; seen: number }[];
  wanted: { minutes: number; choice: string; stopped?: string };
}
```

The kept packets are S2b's `KEPT` without the rune packets, plus SMSG_HIGHEST_THREAT_UPDATE, SMSG_THREAT_UPDATE, SMSG_THREAT_REMOVE, SMSG_THREAT_CLEAR, SMSG_UPDATE_OBJECT and SMSG_COMPRESSED_UPDATE_OBJECT. The update objects are stored decoded (`decodeUpdateValues` with the members' and NPCs' GUIDs), and an update object that sets none of their fields is dropped.

- [ ] **Step 3: Types, tests, stage**

Run: `node --test tests/parity-druid.test.ts`, `npx tsc --noEmit -p .`
`git add tools/parity-druid.ts`

---

### Task 5: Paritydru, the sheet again (live, needs the controller)

From here to the end of Task 8, **src/ is not edited**.

- [ ] **Step 1: Log in**

Ask the controller to confirm that the reference client is open on one tab and that nothing else uses the test account. Then run `bash tools/parity-login.sh Paritydru`.
Expected: `in the world as Paritydru`.

- [ ] **Step 2: The missing talent and the sheet**

Run `ClearTarget()` and `.learn 65139` (with MSYS_NO_PATHCONV=1), then `node tools/parity-character.ts read druid:healer`. No bot has joined yet, so no stray buff.
Then run `node --test tests/engine-sheet-parity.test.ts`.
Expected: PASS for `druid:healer`.
- If it fails, compare the new fixture's values with the old (mana, mp5Casting, mp5Resting, heal, spellCrit, stat5). A changed value is S3a's engine or the server's; find the cause at its source and report it before going on.
- Stage the sheet fixture only if its values changed, and say why.

- [ ] **Step 3: The server's values**

Run `node tools/parity-druid.ts config`.
Expected: Rate.Mana 1 (runner.ts `MANA_RATE`), MapUpdateInterval 10, as in S2b. If Rate.Mana is not 1, stop and report it (a question for Fable).

---

### Task 6: The setup and the probe (live)

- [ ] **Step 1: Setup**

Run `node tools/parity-druid.ts setup`.
Expected:
- ten raid members online, in the groups of `GROUPS`;
- every bot but the warrior answering its whisper with the strategy change;
- the two NPCs on the warrior (their SMSG_ATTACKSTART at him), standing in the stack;
- no 50720 Vigilance on any member, and 50720 no longer known to the warrior;
- Paritydru's buffs equal to the S0 list (33891, 34123, 48422 and the raid buffs).

If a bot will not go passive, or the warrior does not take both NPCs, see Step 3.

- [ ] **Step 2: Probe**

Run `node tools/parity-druid.ts probe`.
Expected:
- heal and periodic logs for each cast, with SMSG_SPELL_START/GO power values;
- both NPCs' threat updates listing the warrior, and Paritydru after his first tank heal;
- no threat on either NPC from a heal on a passive member;
- update values for all ten members and Paritydru's mana at most a few hundred ms apart;
- a clock jitter of tens of ms;
- every member within 10 yd of the stack's middle.

Also list **every aura** on the members and on Paritydru (SMSG_AURA_UPDATE_ALL after `.unaura all`), and watch the warrior for a minute: he is not cleaned and keeps buffing. For each aura that changes healing taken (MOD_HEALING_PCT 118, MOD_HOT_PCT 285, MOD_HEALING 115, MOD_HEALING_RECEIVED 283, SCHOOL_HEAL_ABSORB 301) and has no record in characters.json, add its id to `REFERENCE_SPELLS` (src/engine/character/specs.ts), run `node tools/character-data.ts`, `npm test` and `node tools/golden.ts`, then stage both files. This is the only src/ change allowed here, made before the captures start. One example would be a prot paladin's Improved Devotion Aura if `.unaura all` did not take it.

- [ ] **Step 3: If the setup does not hold**

- **A bot does not go passive:** read PB's chat command parsing (`ChangeStrategyAction`, the `co`/`nc` commands) and send the form it takes. If no form works, report it to the controller (Fable's decision 1 assumed it works).
- **The warrior takes only one NPC:** spawn the second at the first one's spot so that his AoE threat (Thunder Clap) reaches both, or keep one NPC. The split then shows only as "all to one", and the report says so.
- **The NPCs turn to Paritydru:** report it. His healing threat over the tank's is then a finding about the warrior bot, not about the rule.

- [ ] **Step 4: Note what was found**

In the task's report: the groups, the distances, the clock, the auras listed, any REFERENCE_SPELLS addition, and the probe's sample packets (decoded).

---

### Task 7: The raid capture (live, about 18 minutes)

- [ ] **Step 1: The run**

Run in the background: `node tools/parity-druid.ts raid --minutes 18` (about 20–25 rounds and the `noglyph` segment). Watch it with `node tools/agent.ts state`. After an interruption, run it again with `--resume`.

- [ ] **Step 2: Read the capture for AzerothCore's own behaviour**

Before writing tests, note in the report:
- which unit is the caster of the bloom's heal log (the holder or the druid: CastCustomSpell by the holder, D l.679; HealBySpell's healer);
- whether a Tranquility tick ever lands in group 2;
- Wild Growth's targets per cast against the members' health shares at its go;
- the threat packets around each tank heal;
- the counts of direct heals, ticks, blooms per stack count, Swiftmends (with and without the glyph), Nourishes per HoT count, Wild Growths and Tranquilities;
- the update-object rate.

- [ ] **Step 3: Stage**

`git add tests/fixtures/spells/paritydru-raid.json`

---

### Task 8: The mana capture (live, about 12 minutes)

- [ ] **Step 1: The run**

Run in the background: `node tools/parity-druid.ts mana --minutes 12`.

- [ ] **Step 2: Read it**

Note in the report:
- the regeneration per second in each segment (from the update values), against the sheet's mp5Casting / 5 and mp5Resting / 5;
- the mana gained in the 2 s windows after each `*-fsr` Rejuvenation, which hold the switch at 5 s (an amount, not a time: P l.2022–2025);
- Innervate's ticks;
- the caster segment's costs against the Tree's.

Then run `node tools/parity-druid.ts done`.

- [ ] **Step 3: Stage**

`git add tests/fixtures/spells/paritydru-mana.json`

---

### Task 9: The engine's view and replay of the captures

**Files:**
- Create: `tests/parity-druid-view.ts`
- Test: `tests/parity-druid-view.test.ts`

- [ ] **Step 1: Read the engine paths the replay calls**

Read and note, with their lines:
- `cast.ts` launch: the heal effects through `heal.ts launchHeal` (the roll `effectValue`, Swiftmend's case), `critHeal`, `healBySpell` (the heal log `casterState(druid).heals`), the direct heal's threat (cast.ts l.1023, `forwardAssistThreat`), `threat.ts threatSpells` (SpellLevel over the targets);
- the HoT applies (`auras.ts applyAura`: amounts at apply, no haste unless ATTR5 0x2000) and ticks (`heal.ts healTick`, from cast.ts tick);
- Lifebloom's script (druid.ts l.51–83);
- Wild Growth's target choice (druid.ts l.129–142) and decay (l.162–183);
- Tranquility's party area (cast.ts l.312–320);
- the procs (procs.ts: Omen's `ppmChance`, Living Seed, Revitalize, Nature's Grace, the T10 4P, Echoes of Light, the relic);
- the runner's `regenerate` (runner.ts l.516–533) and the five-second rule.

Then list **every draw from the druid's random stream**, in order, per event kind: the heal roll, the crit roll, a proc's chance roll (which procs draw at 100 %?), Revitalize's roll before its power switch (Fable's decision 5, S3a), Echoes of Light's target, the HoT crit. The replay hands each draw its logged decision through the scripted stream (S2b's `Rng.script`, tests/scripted-rng.ts); write the list into the replay's comment.

- [ ] **Step 2: The view**

Create `tests/parity-druid-view.ts`, after `tests/parity-dk-view.ts`:

```ts
// The engine's view and replay of the Restoration Druid's reference captures (stage S3b, docs/superpowers/plans/2026-11-25-resto-druid-s3b.md
// Task 9): Paritydru's sheet with the buffs each segment held (enhancements false, as S0's parity; without 33891 in the caster segment;
// without the Glyph of Swiftmend in the noglyph segment), a unit per raid member with the health, maximum health and mana of every
// server update (SMSG_(COMPRESSED_)UPDATE_OBJECT's values) and the auras of the log (SMSG_AURA_UPDATE), the two NPCs with the threat
// entries the server listed for the tank; and a replay that runs the engine's runner in 1 ms steps with the druid's logged casts
// injected at their go's server time, each draw handed its logged decision.

import { readFileSync } from "node:fs";
import type { DruidFixture, DruidPacket, DruidSegment } from "../tools/parity-druid.ts";

const load = (name: string): DruidFixture => JSON.parse(readFileSync(new URL(`./fixtures/spells/${name}`, import.meta.url), "utf8")) as DruidFixture;
export const RAID: DruidFixture = load("paritydru-raid.json");
export const MANA: DruidFixture = load("paritydru-mana.json");
/** Paritydru's race: Night Elf (4), as tests/druid-helpers.ts druidSheet and the S0 fixture. */
export const PARITYDRU_RACE = 4;
/** A time the server reaches only at its next update: one map update plus the run's jitter (S2b's toleranceOf). */
export const toleranceOf = (c: DruidFixture): number => c.config.mapUpdateInterval + c.clock.jitter;
/** The mana tolerance for a span the server's update cuts: the regeneration over one tolerance, rounded up, plus 1 for the fraction. */
export const manaToleranceOf = (c: DruidFixture, perSecond: number): number => Math.ceil(perSecond * toleranceOf(c) / 1000) + 1;

export class DruidView {
  // The members' health and maximum before packet i (the last update value at or before it); Paritydru's mana at the last 2 s packet
  // or spend before it; everyone's auras before packet i; Paritydru's sheet at packet i, built from the auras the log shows on him
  // then (33891, 48422, 34123, the glyphs, the raid buffs), not from the tool's segment record.
  // The aura check runs over the whole capture, for every member, the warrior (not cleaned, he keeps buffing) and Paritydru
  // [Fable]: an aura that changes healing taken, healing done, crit, mana or threat and has no record is an error naming it and the
  // packet. On Paritydru, an aura outside his sheet's buff list is an error unless the view lists it as inert for the comparisons,
  // with the reason (e.g. a shout's stamina: health only). A 50720 Vigilance on Paritydru is always an error.
}
export class DruidReplay {
  // As DkReplay: one world per run, the druid runner-enabled (its mana the first update value), a player unit per member with its
  // group (Unit.group, friendly.ts) and the position of the round's start, the NPCs as creatures with the threat the server listed
  // for the tank set on their `threat` map at their first threat update (u.threat[tank.id] = value / 100), the druid's entry left to
  // the engine. At each packet's server time:
  // - the druid's SMSG_SPELL_GO of a kit spell: the cast as launch does it (Step 1), its targets the go's hit list;
  // - an SMSG_UPDATE_OBJECT value of a member: its health and maximum set to the server's, unless a heal of the druid's in the same
  //   update is still to come (the heal's packet comes before the update object, Map::SendObjectUpdates at the update's end);
  // - `.damage` (the druid's SMSG_ATTACKERSTATEUPDATE at a member, HITINFO_AFFECTS_VICTIM, CM l.3266–3267) and the NPCs' swings at the
  //   tank: the health follows from the next update value, not from the replay;
  // - an aura update on Paritydru that changes his sheet's buffs or glyphs (the form, 48422, 54824): the view's sheet from then on.
  // Collected: the engine's heal log entries with the packet index that caused them, the druid's mana at each 2 s packet and spend,
  // each NPC's druid threat at each of its threat updates, the engine's aura events.
}
```

Fill the bodies after Step 1's reading, with S2b's `DkView`/`DkReplay` as the pattern (the 1 ms `#advance`, the scripted stream's `#pad`/`#drew`, `unmatched`).

**The sheet at a packet:** `sheetOf({ cls: "druid", role: "healer", race: 4, icc: false, enhancements: false, buffs })`, where `buffs` are the auras the log shows on Paritydru at that packet (in `caster`, without 33891, 48422 and 34123), then the glyphs the log shows (tests/druid-helpers.ts shows how a sheet without a passive is made). If `sheetOf` cannot leave out a glyph, build that sheet in the view the way druid-helpers' `druidSheet(keep)` filters `auras`, and say so.

**A member's unit:** a player of its class with a sheet only where the engine needs one. A passive bot has none. Its maximum health and health come from the log, and its healing-taken auras are engine Auras from the log with their records. If `addUnit` needs a sheet for a player, give it the class's S0 sheet if there is one; otherwise use a minimal sheet with the logged maximum health, and report which fields the heal path read from it.

- [ ] **Step 3: The replay's own check**

As S2b's `tests/parity-druid-view.test.ts` pattern: the engine's runner plays one round of `nextRound(0)` in `druidLab` (extended to ten players in two groups and two NPCs with threat on the tank; build the lab in the test file). Its stream and state are converted into a `DruidFixture` (packets built from the engine's events: the goes with their hit lists, heals, ticks, energizes, auras, update values every 10 ms, threat updates every 1 000 ms), replayed, and the replay's heal log, mana values and threat values must equal the runner's own, in order. If they differ, the replay is wrong: fix the replay.

- [ ] **Step 4: Run it**

Run: `node --test tests/parity-druid-view.test.ts`
Expected: PASS.

- [ ] **Step 5: Stage**

`git add tests/parity-druid-view.ts tests/parity-druid-view.test.ts`

---

### Task 10: The exact comparisons

**Files:**
- Test: `tests/engine-druid-parity.test.ts` (create)

- [ ] **Step 1: Write the exact tests**

Each part prints its count and its tolerance. "Equal" means equal, with no tolerance on any amount.

**(a) Every direct heal is one roll of the engine's chain.** For each of Paritydru's SMSG_SPELLHEALLOGs of Healing Touch, Regrowth's direct part, Nourish, Swiftmend and Tranquility's ticks:
- the engine's `launchHeal` on the view's druid and target (their auras of that moment), for a roll k of its range (`drawFor`) and the logged crit (the crit draw handed it);
- then `critHeal` when crit;
- some k gives exactly the logged `heal`. Use the binary search over k (S1b2's `rollsGiving`); the rolls found reach both ends of the range within S1b2's `endShare` at the n seen.
- A draw-count check as S2b's `swingOf`: the engine drew exactly the draws given.

The **overheal**: the engine's `heal − min(heal, max − health)`, with the health the replay held, equals the logged `overheal`. A heal in an update where the member's next update value shows an unlogged change (a regeneration tick, P l.2028–2075) is compared against both healths. It counts as ambiguous, and at most 10 % may be.

**(b) Every HoT tick** of Rejuvenation, Regrowth, Lifebloom, Wild Growth, the T10 4P's Rejuvenation and Tranquility's HoT:
- its logged heal equals the engine's tick of the aura the replay's unit holds (made at the apply, the done percent at the tick, SAE l.584–592, l.6667–6668), heal and overheal, in order per aura;
- the tick count per aura equals the engine's;
- each tick's time is within `toleranceOf` of the engine's;
- no tick crits (none may, unless the engine says it can).

At least 600 ticks.

**(c) Lifebloom's bloom.** For each logged 33778 heal: the engine's bloom at that expiry (druid.ts l.66–81) equals it, with the stack count the last aura update showed (1, 2 or 3; each count seen at least 5 times). Its 64372 energize amount equals the engine's mana. No bloom comes from a recast at 3 stacks (SA l.1088–1109): the aura update shows a refresh and no 33778 follows.

**(d) Swiftmend.**
- **With the glyph:** the logged heal equals the engine's (`swiftmendHeal`: the shorter of the druid's Rejuvenation and Regrowth, 4 or 6 ticks, SE l.1577–1627), and the aura stays (no removal in the aura updates, SE l.1633–1635).
- **In `noglyph`** (six Swiftmends): the consumed aura's removal comes in the same server update, and it is the one the engine removes. Three take Rejuvenation (4 ticks) and three take Regrowth (6 ticks), each the shorter one (SE l.1583–1598). The test asserts that both kinds were seen at least 3 times.

**(e) Nourish with 0–4 HoTs.** Covered by (a) at each HoT count, the count read from the log's auras on the target at the go: Paritydru's PERIODIC_HEAL effects, a Lifebloom of any stacks as one. The engine's count must equal it. Each count 0–4 must be seen at least 3 times. Counts 3 and 4 can only come on the tank, the one Lifebloom holder (Task 3's `nourishWith`). The fixture's `nourishes` (the page's count) is printed beside the log's, as a check of the tool.

**(f) Wild Growth.**
- **The choice:** for each go, the engine's target list (the script's areaTargets on the replay's units: their health shares at the go, all within 15 yd by the round's positions) equals the go's hit list as a set. At least once it holds a group-1 member when cast at a group-2 one.
- **The decay:** each tick equals (b), and the amounts fall per tick as the engine's: base + pct(6 − r × (n − 1)) (D l.2092–2098).
  - The test asserts r = 1.4 and writes the reason beside it: Paritydru wears the T10 2P (70658 in his sheet's auras), and SetTickHeal does AddPct(_baseReduction, −30) on the starting 2 (D l.2082–2086). So the spec's "fall by 2 %" holds only without the set (night report S3a).
  - If 70658 is not in his sheet, the expected r is 2 and the test says so.

**(g) Tranquility's group.** Every logged Tranquility heal and HoT is on a group-1 member. For each channel, the set of members healed per tick equals the engine's party area (cast.ts l.312–320). Each group-2 member was hurt during at least one channel and got nothing.

**(h) The Tree aura.** In the `round` segments every healed member holds 34123 by the log, and (a) and (b) pass with it. In `caster`, none holds it, and (a) and (b) pass without it.

**(i) Living Seed (a 100 % proc on a crit, exact)** [Fable]. spell_proc's row for −48496 has chance 0, so the DBC's 100 applies, with HitMask crit (2).
- Every crit of Healing Touch, Regrowth, Nourish or Swiftmend applies the seed to its target in the same update (its aura update), with the engine's amount (the share of the crit), and no non-crit does.
- Every seed's bloom (48503 heal) equals the engine's.
- Blooms arise only on the tank: only the NPCs' swings proc them, and `.damage` procs nothing (CM l.3264). Hence the round's Healing Touch at the tank (Task 3).
- The test requires at least 5 blooms and at least 15 seeds applied, and prints both counts.

**(j) Mana.**
- **Costs:**
  - an instant cast's `start.power − go.power` (the same update) equals the engine's `powerCostOf` exactly: 0 under Clearcasting, the Tree's −20 % on Rejuvenation, Regrowth, Lifebloom and Wild Growth only (5420), none in `caster`;
  - a cast-time spell's difference equals the cost less the engine's regeneration over its logged cast time, within `manaToleranceOf`.
- **Refunds:** (c)'s bloom mana; Revitalize's energize amounts on Paritydru; Innervate's ten ticks, each equal to the engine's (D l.618–633).
- **Regeneration, per window** [Fable]. Paritydru's mana is known only at the 2 s regeneration packets and at each spend or energize (P l.2022–2025); between them the regeneration writes the field without sending it (l.2025). So:
  - each window between two known values with no spend and no energize inside: its gain equals the engine's regeneration over the window, within `manaToleranceOf`. That is the casting rate while less than 5 000 ms have passed since the last spend (U l.13330–13333), the resting rate after it, in and out of combat alike (StatSystem.cpp l.948–970; P l.1920–1930);
  - **the five-second switch is checked as an amount, not a time:** each window that holds the switch is compared as the engine's casting part plus its resting part. The windows on either side check the two rates alone;
  - the mutant at 4 500 ms (Task 12) moves 500 ms of each such window from one rate to the other. At the sheet's rates (mp5Resting 838, mp5Casting 479) that is about 36 mana, far above `manaToleranceOf`. The test prints that margin;
  - the SMSG_POWER_UPDATE of a 2 s tick and the update value of the same update are equal.
- **Energized:** the Coliseum trinket's stacks (aura updates) in the regeneration, as the engine holds them.

**(k) Healing threat.** For each NPC threat update listing Paritydru, his value equals `uint32(f(engine threat) × 100)` from the NPC's `threat` map in the replay at that server time. That is the sum of:
- 0.5 × each effective heal on the tank, split over the two NPCs (TM l.772–798);
- the SpellLevel part over the cast's targets (S l.5803–5832);
- HoT ticks with the modifiers;
- energizes without them (SAE l.6701–6705, l.6873; U l.8203);
- Subtlety's −30 %.

A druid event within `toleranceOf` of the update's time may fall on either side: try both and count the ambiguous ones (at most 10 %). Also assert: no heal on a passive member changed either NPC's druid value, and Paritydru's first entry on each NPC came with his first tank heal (S l.3180–3184).

- [ ] **Step 2: Run them**

Run: `node --test tests/engine-druid-parity.test.ts`
Expected: all PASS.

A failure is a finding, not a test to loosen. Print the packet, the engine's values and the view's auras, then find the rule. Fix the engine at its source with the AzerothCore line (src/ is free again after Task 8), then run `npm test` and `node tools/golden.ts`. Report every finding and its fix.

- [ ] **Step 3: Stage**

`git add tests/engine-druid-parity.test.ts`

---

### Task 11: The coarse statistics

**Files:**
- Test: `tests/engine-druid-parity-stats.test.ts` (create)

- [ ] **Step 1: Write them**

As S2b's `engine-dk-parity-stats.test.ts`: the z of an observed count against the sum of Bernoulli chances, each chance read through the engine's code at that moment (the view), with the band `BAND = 4.5` (S2b's, the owner's coarse check). Each test prints n, observed, expected and z.
- **Heal crits:** each direct heal of (a) against the engine's crit chance for it (`shareOf` over the crit draw, tests/scripted-rng.ts).
- **Omen of Clarity:** each cast or heal event the engine's `ppmChance` lets roll (procs.ts l.221–241: the base cast time with its 1 500 ms floor; never Revitalize), against the observed Clearcasting applies (16870's aura updates).
- **Revitalize:** each Rejuvenation and Wild Growth tick, 15 % (spell_proc l.120, D l.1578–1603), against the observed energizes.
- **Also counted, not tested:** the T10 4P's procs and Echoes of Light, whose amounts are exact in Task 10. Their n is small.

**Known limits** (in the file's comment and the night report): about 20 rounds give roughly 500 direct heals (a 20 % crit rate has σ ≈ 1.8 points at n = 500), about 100 Omen chances and about 1 000 Revitalize chances. A bias below about 8 points of crit cannot be seen at 4.5 σ.

- [ ] **Step 2: Run, then the whole suite**

Run: `node --test tests/engine-druid-parity-stats.test.ts`, then `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.
Expected: all pass, `all 36 runs identical`. A z at or above the band is a finding; do not widen the band.

- [ ] **Step 3: Stage**

`git add tests/engine-druid-parity-stats.test.ts`

---

### Task 12: The deliberate engine errors

**Files:**
- Modify: `tools/parity-mutants.ts`, `tests/parity-mutants.test.ts`

- [ ] **Step 1: A suite per class**

`Mutant` gets `suite: "dk" | "druid"`. `PARITY` becomes `SUITES: Record<"dk" | "druid", readonly string[]>`: the DK's three files, and the druid's `tests/engine-druid-parity.test.ts`, `tests/engine-druid-parity-stats.test.ts` and `tests/parity-druid-view.test.ts`. The runner runs a mutant's suite only, plus its baseline. The existing mutants get `suite: "dk"`. `--suite druid` limits a run.

- [ ] **Step 2: The druid's mutants**

Add these (each `find` must occur exactly once; `tests/parity-mutants.test.ts` checks it, and Step 3 corrects any text that moved):

```ts
const HEAL = "src/engine/spells/heal.ts", DRUID = "src/engine/spells/scripts/druid.ts", CAST = "src/engine/spells/cast.ts", AURAS = "src/engine/spells/auras.ts",
  THREAT = "src/engine/spells/threat.ts", DAMAGE = "src/engine/spells/damage.ts", RUNNER = "src/engine/spells/runner.ts";
const D_EXACT = "tests/engine-druid-parity.test.ts", D_STATS = "tests/engine-druid-parity-stats.test.ts";
// in MUTANTS:
  { suite: "druid", name: "the bloom's bonus for one stack", file: DRUID, find: "heal = healingDone(caster, holder, bloom, 1, heal, undefined, { stack });", replace: "heal = healingDone(caster, holder, bloom, 1, heal, undefined, { stack: 1 });", fails: [D_EXACT] },
  { suite: "druid", name: "the bloom gives the whole base cost back", file: DRUID, find: "caster.sheet!.baseMana * stack) / 100) / 2);", replace: "caster.sheet!.baseMana * stack) / 100));", fails: [D_EXACT] },
  { suite: "druid", name: "haste on HoT ticks", file: AURAS, find: "  // UNIT_MOD_CAST_SPEED, as int32.\n  const speed = hasAttr(spell, ATTR.HASTE_AFFECTS_PERIODIC) ? castSpeedOf(caster) : undefined;", replace: "  // UNIT_MOD_CAST_SPEED, as int32.\n  const speed = castSpeedOf(caster);", fails: [D_EXACT] },
  { suite: "druid", name: "heal threat on the healer's enemies, not the target's", file: CAST, find: "u.threat[assisted.id] !== undefined", replace: "u.threat[assistant.id] !== undefined", fails: [D_EXACT] },
  { suite: "druid", name: "a direct heal's threat at 1 × the heal", file: CAST, find: "forwardAssistThreat(world, healer, target, f(f(gain * 0.5)", replace: "forwardAssistThreat(world, healer, target, f(f(gain * 1)", fails: [D_EXACT] },
  { suite: "druid", name: "SpellLevel threat not split over the targets", file: THREAT, find: "threat = f(threat / targets.length);", replace: "threat = f(threat);", fails: [D_EXACT] },
  { suite: "druid", name: "Wild Growth's decay from 7 %", file: DRUID, find: "const bonus = f(6 - reduction);", replace: "const bonus = f(7 - reduction);", fails: [D_EXACT] },
  { suite: "druid", name: "Wild Growth's glyph ignored", file: DRUID, find: "holds(caster, GLYPH_OF_WILD_GROWTH) ? 6 : 5", replace: "holds(caster, GLYPH_OF_WILD_GROWTH) ? 5 : 5", fails: [D_EXACT] },
  { suite: "druid", name: "Tranquility on the raid, not the group", file: CAST, find: "isValidAssistTarget(world, caster, u) && isInPartyWith(caster, u)\n", replace: "isValidAssistTarget(world, caster, u)\n", fails: [D_EXACT] },
  { suite: "druid", name: "Nourish × 1.25 with a HoT", file: HEAL, find: "mod = f(mod * f(1.2));", replace: "mod = f(mod * f(1.25));", fails: [D_EXACT] },
  { suite: "druid", name: "Nourish's glyph counts one HoT more", file: DRUID, find: "addPct(heal, glyph.amount * count, true)", replace: "addPct(heal, glyph.amount * (count + 1), true)", fails: [D_EXACT] },
  { suite: "druid", name: "Swiftmend takes 5 Rejuvenation ticks", file: HEAL, find: "REJUVENATION_FLAG ? 4 : 6", replace: "REJUVENATION_FLAG ? 5 : 6", fails: [D_EXACT] },
  { suite: "druid", name: "the Tree aura ignored on healing taken", file: HEAL, find: "const pcts = held.filter((e) => e.aura === MOD_HEALING_PCT).map((e) => e.amount);", replace: "const pcts = held.filter((e) => e.aura === MOD_HEALING_PCT && e.spell !== 34123).map((e) => e.amount);", fails: [D_EXACT] },
  { suite: "druid", name: "a heal crit +100 %", file: HEAL, find: "? heal : Math.trunc(heal / 2);", replace: "? heal : heal;", fails: [D_EXACT] },
  { suite: "druid", name: "the five-second rule 4 500 ms", file: RUNNER, find: "now - state.lastSpend < 5000 ?", replace: "now - state.lastSpend < 4500 ?", fails: [D_EXACT] },
  { suite: "druid", name: "the base-mana share of a cost over 90", file: DAMAGE, find: "* spell.cast.manaCostPct) / 100));\n  if (spell.cast.manaCostPct && spell.cast.powerType === POWER.HEALTH)", replace: "* spell.cast.manaCostPct) / 90));\n  if (spell.cast.manaCostPct && spell.cast.powerType === POWER.HEALTH)", fails: [D_EXACT] },
  { suite: "druid", name: "Innervate over 9 ticks", file: DRUID, find: "return Math.trunc(pctOf(caster.sheet.baseMana, amount) / totalTicks);", replace: "return Math.trunc(pctOf(caster.sheet.baseMana, amount) / (totalTicks - 1));", fails: [D_EXACT] },
  // + Revitalize at 30 % and Omen of Clarity at 7 procs a minute, failing D_STATS: their texts after Task 9 Step 1's reading (procs.ts,
  //   scripts/druid.ts); and Living Seed on every heal, failing D_EXACT.
```

The crit text `? heal : Math.trunc(heal / 2);` is critHeal's (heal.ts l.259). The haste mutant changes only applyAura's speed (the second of the two identical `const speed` lines), which is why its `find` includes the comment line before it.

- [ ] **Step 3: Run**

Run: `node --test tests/parity-mutants.test.ts` (fix any `find` to the source), then `node tools/parity-mutants.ts --suite druid`, then `node tools/parity-mutants.ts` (both suites, about 10 min with 4 jobs).
Expected: every druid mutant killed, none broken, the DK's 16 killed with its one expected survivor. A surviving mutant is a finding: strengthen the comparison, never the mutant. If the captures cannot see the rule, mark it `expectedSurvivor: "<reason>"` and report it.

- [ ] **Step 4: Stage**

`git add tools/parity-mutants.ts tests/parity-mutants.test.ts`

---

### Task 13: The night report

- [ ] **Step 1: Append the entry**

Append "Restoration Druid S3b: the druid against the reference server (date)" to `docs/NIGHT-REPORT.md`, as S2b's entry. It names:
- **Built:** the new decoders (threat lists, update values); the packet log keeping update objects whole; the tool and its commands; the replay;
- **The setup:**
  - Paritydru, his missing talent 65139 learned, the sheet re-read;
  - GM Island and `.mgt raid heal`, passive bots, the groups, `.unaura all`;
  - the warrior bot holding two NPCs 32854;
  - `.damage`'s hurt plan; `.cooldown` for Tranquility; no god mode, `.gm off`;
- **The values read:** the server's (Rate.Mana, MapUpdateInterval) and the clocks (jitter per run), with the tolerances used;
- **The counts:** heals, ticks, blooms per stack, Swiftmends, Nourishes per HoT count, Wild Growths, Tranquilities, Living Seeds, threat updates compared and the ambiguous share, mana spans;
- **What the captures showed about AzerothCore** (Tasks 7–8 Step 2), and every finding with its fix and line;
- **The mutants** killed, and any survivor with its reason;
- **Not verified:**
  - Remove Curse and its dispel bloom (not captured);
  - range and line of sight (all stacked);
  - the browser (S3b shows nothing new);
  - the T10 4P and Echoes of Light rates (n small);
  - the regeneration of the passive bots (read, not compared).

`git add docs/NIGHT-REPORT.md`

---

## Self-review notes (done while writing)

- **The spec's S3b, covered:**
  - **Setup:** gear and premade, with the sheet re-checked → Task 5; the hurt members in two groups → the setup section, Tasks 4 and 6; two enemies from `.npc add temp` → the setup section, Task 6.
  - **Exact:** every heal and tick with crits and overheal → 10a, 10b; bloom 1–3 → 10c; Swiftmend → 10d; Nourish with and without HoTs → 10e; Tranquility on its group → 10g; Wild Growth's choice and decay → 10f; the Tree aura → 10h; mana costs, refunds, regeneration, the five-second rule, Innervate → 10j; healing threat → 10k.
  - **Coarse:** crit, Omen, Revitalize → Task 11. Living Seed is exact (10i, Fable's decision 4).
  - **Mutants:** a wrong bloom factor, haste on HoTs and threat on the healer are the first, fourth and third of Task 12's list.
- **The coordinator's points:** the character and the database read (the setup section); the decoders (Task 1); the tolerances from the update and the jitter (`toleranceOf`, `manaToleranceOf`); short captures (18 and 12 min); AzerothCore lines throughout; Fable's decisions at the end.
- **Where exactness has a tolerance, and why:**
  - times (ticks) within one update plus the jitter;
  - mana per window between its known values (the 2 s packets, spends, energizes), the five-second switch as an amount, within one update's regeneration plus 1;
  - threat events on an update's edge, and overheals in an update with an unlogged regeneration tick: either side accepted, the ambiguous share capped at 10 %;
  - every amount is exact.
- **Risks:**
  - the bots may not stay passive, or the warrior may not hold both NPCs (Task 6 Step 3);
  - health update objects of ten members fill the packet log within a minute or so (the 5 s reads);
  - the warrior bot may cast Vigilance again from his strategy after `.unlearn` (the capture stops on it);
  - fewer than 5 Living Seed blooms in 23 minutes (the count is reported; Task 10i then fails as a finding of the setup);
  - the replay mirrors launch (Task 9 Step 3 checks the mirror);
  - Tranquility's 8 min cooldown (`.cooldown`);
  - the 4.5 σ bands see only gross errors at these n (Task 11's known limits).
- **Types:** `decodeThreatUpdate`, `decodeHighestThreatUpdate`, `decodeThreatRemove`, `decodeThreatClear`, `decodeUpdateValues`, `UNIT_FIELD`, `UnitValues` (Task 1); `readConfig` (Task 2); `SPELL`, `LOGGED`, `TREE`, `NPC_ENTRY`, `Role`, `Member`, `GROUPS`, `hurtPlan`, `RoundKind`, `ROUND_KINDS`, `At`, `Cast`, `nourishWith`, `nextRound` (Task 3); `DruidPacket`, `DruidSegmentKind`, `DruidSegment`, `DruidFixture` (Task 4); `RAID`, `MANA`, `PARITYDRU_RACE`, `toleranceOf`, `manaToleranceOf`, `DruidView`, `DruidReplay` (Task 9); `Mutant.suite`, `SUITES` (Task 12).

---

## Decisions taken with Fable (25 Nov 2026)

All eight questions of the first draft were settled with the recommendations, with additions. The plan above follows them.

1. **The raid members:** playerbots through `.mgt raid heal`, made passive with mod-playerbots' `passive` strategy. A second account (WEBTEST2) has no character and would need a second tab.
2. **The members' health:** from the server's update objects (Task 2's packet log change).
   - Addition: Paritydru's mana appears there only at the 2 s regeneration packet and on spending or energizing (P l.2022–2025).
   - So the five-second switch is checked as a mana amount per window, not as a time (Task 10j).
3. **The threat holder:** the warrior bot, active.
   - Addition: his Vigilance 50720 (PB TankWarriorStrategy.cpp l.128–130; 10 % of its holder's threat redirected) must never sit on Paritydru.
   - The setup unlearns it on the warrior and removes any aura of it. If it still appears on Paritydru, the capture stops (Task 4).
4. **Living Seed:** exact (Task 10i). spell_proc's −48496 has chance 0, so the DBC's 100 applies, with HitMask crit.
5. **Swiftmend's consuming path:** live, in the `noglyph` segment, with six Swiftmends rather than three: three with the shorter Rejuvenation and three with the shorter Regrowth, each after `.cooldown 18562` (Task 4).
6. **The caster-form segment:** included.
   - Addition: every HoT of Paritydru's expires before and after each form change.
   - Addition: his buff list (48422, 34123 and the rest) is read from the log, not from the tool (Tasks 4 and 9).
7. **The missing talent:** `.learn 65139`, then read the sheet (Task 5).
8. **Stray buffs:** removed from the passive bots once.
   - Addition: the view's aura check runs over the whole capture, also for the warrior (not cleaned, he keeps buffing) and for Paritydru (Task 9).

**Settled in this revision (the coordinator's points):**
- **Nourish with 3 or 4 HoTs:** only on the tank, the one Lifebloom holder. The preparation casts are defined in `nourishWith` (Task 3):
  - for 4: Rejuvenation, Regrowth and Wild Growth at the tank, after the round's Lifeblooms;
  - the tank has the lowest share in that round, so Wild Growth keeps him.
- **The warrior with `stay`:** the NPCs are spawned right at the stack (Task 4 setup step 9).
- **Living Seed's blooms:** they arise only on the tank, so every round has a Healing Touch at him. The raid capture runs on (at most 5 minutes) until at least 5 blooms are in it, and the test requires 5 blooms and 15 seeds.
- **Wild Growth's decay of 1.4 a tick:** right because Paritydru wears the T10 2P (D l.2082–2086). Test 10f states that reason and checks 70658 in his sheet.
