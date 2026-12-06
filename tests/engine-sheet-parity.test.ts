import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import data from "../src/generated/characters.json" with { type: "json" };
import { sheetOf, shownAttackPower } from "../src/engine/character/sheet.ts";
import type { Role } from "../src/engine/types.ts";
import { MELEE_SPECS, SPECS } from "../src/engine/character/specs.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { healingPowerOf } from "../src/engine/spells/heal.ts";
import { procConditionsOf, procOf, scriptNamesOf, spellInfo } from "../src/engine/spells/data.ts";

// The sheets against the AzerothCore reference server (stage S0's parity check): the reference
// characters, made like our sheet assumes them (tools/parity-character.ts: level 80, the spec's
// talents and glyphs, the gear, the buffs it then held), read through the reference client. Gems and
// enchants cannot be put on by command, so both sides go without them. The characters: Valdris (Human
// Death Knight, as in the raid), Paritymag (Gnome Mage, like Almaamanar) and Paritydru (Night Elf Druid,
// like Khaonan): the owner's first characters; Paritypal (Dwarf Paladin, like Durgur; S6a Task 1); Paritypri (Human
// Priest, like Stalorent; S7a1 Task 1).
const REFERENCE: readonly { key: string; race: number }[] = [
  { key: "deathknight:tank", race: 1 },
  { key: "mage:ranged", race: 7 },
  { key: "druid:healer", race: 4 },
  { key: "paladin:tank", race: 3 }, // Paritypal: a Dwarf, like Durgur (training/Looks.ts)
  { key: "priest:healer", race: 1 }, // Paritypri: a Human, like Stalorent (training/Looks.ts; S7a1 Task 1)
];
const spells = (data as unknown as { spells: Record<string, unknown> }).spells;

for (const { key, race } of REFERENCE) {
  test(`the ${key} sheet equals the reference server's character (tests/fixtures/sheets)`, () => {
    const fixture = JSON.parse(readFileSync(`tests/fixtures/sheets/${key.replace(":", "-")}.json`, "utf8")) as { buffs: number[]; stats: Record<string, number> };
    const f = fixture.stats;
    const [cls, role] = key.split(":") as [string, Role];
    const s = sheetOf({ cls, role, race, icc: false, enhancements: false, buffs: fixture.buffs.filter((id) => spells[id]) });
    const exact: [string, number, number][] = [
      ["health", s.maxHealth, f["health"]!], ["mana", s.maxMana, f["mana"]!], ["armor", s.armor, f["armor"]!],
      ...s.stats.map((v, i) => [`stat${i + 1}`, v, f[`stat${i + 1}`]!] as [string, number, number]),
      // Attack power as the client shows it from the server's fields (UnitAttackPower).
      ["attack power", shownAttackPower(s.attackPowerFields), f["ap"]!], ["ranged attack power", shownAttackPower(s.rangedAttackPowerFields), f["rap"]!],
      ["spell power", s.spellPower, f["sp"]!], ["healing", s.healingPower, f["heal"]!], ["expertise", s.expertise, f["expertise"]!],
      // The defence rating's whole points make the skill (GetDefenseSkillValue).
      ["defence", s.defense - 400, Math.trunc(f["defenseRating"]!)],
      // PLAYER_SHIELD_BLOCK (GetShieldBlock): Player::GetShieldBlockValue, with or without a shield (P l.5275–5282; S2c1 Task 7).
      ["block value", s.blockValue, f["blockValue"]!],
    ];
    for (const [name, ours, theirs] of exact) assert.equal(ours, theirs, name);
    const percents: [string, number, number][] = [
      ["melee crit", s.meleeCrit, f["meleeCrit"]!], ["spell crit", s.spellCrit, f["spellCrit"]!], ["ranged crit", s.rangedCrit, f["rangedCrit"]!],
      ["melee hit", s.meleeHit, f["meleeHit"]!], ["spell hit", s.spellHit, f["spellHit"]!],
      ["dodge", s.dodge, f["dodge"]!], ["parry", s.parry, f["parry"]!], ["block", s.block, f["block"]!],
      // Mana regeneration only for a character with mana (the client's GetManaRegen reads it for anyone).
      ...(s.maxMana > 0 ? [["mana per 5 s casting", s.mp5Casting, f["mp5Casting"]!], ["mana per 5 s resting", s.mp5Resting, f["mp5Resting"]!]] as [string, number, number][] : []),
    ];
    for (const [name, ours, theirs] of percents) assert.ok(Math.abs(ours - theirs) < 0.015, `${name}: ours ${ours}, the server's ${theirs}`);
    // A spec with held self buffs (S7a2 Task 10: the priest's Inner Fire): the runner's sheet after enableCaster, without them, with the held
    // aura folded in (armour) or read at use (healing power), equals the reference too.
    if (SPECS[key]?.held?.length) {
      const world = createWorld({ seed: 1, difficulty: "10n" });
      // The candidates without the proc and script auras, as priestSheet([]) (tests/priest-helpers.ts: S7a2 builds some later, Task 15 enables
      // the full premade); the numbers stay.
      // The reference character's buffs list its own Inner Fire: the runner holds it from the build instead.
      const held = SPECS[key]!.held!;
      const base = sheetOf({ cls, role, race, icc: false, enhancements: false, buffs: fixture.buffs.filter((id) => spells[id] && !held.includes(id)) });
      const candidates = { ...base, auras: base.auras.filter((id) => !procOf(id) && scriptNamesOf(id).length === 0 && procConditionsOf(id).length === 0) };
      const u = addUnit(world, { kind: "player", name: "Parity", cls, role, pos: { x: 0, y: 0 }, facing: 0, maxHp: s.maxHealth, sheet: candidates, group: 0 });
      enableCaster(u, 0, world);
      assert.notEqual(u.sheet, candidates, "the runner's sheet");
      assert.equal(u.sheet!.armor, f["armor"]!, "the runner's armour");
      assert.equal(healingPowerOf(u, spellInfo(48071)), f["heal"]!, "the runner's healing power (Flash Heal's school)");
    }
    // The main hand's damage range as the server sends it (UNIT_FIELD_MINDAMAGE/MAXDAMAGE, UnitDamage 0x610860), for the
    // melee specs (S2a1); the fixture must carry it.
    // The paladin's too since S6b Task 4: S6a's fixture, read in the session that had put the items on one by one, was 0.3 lower (its
    // GetAttackTime 2599: the hasted field over m_modAttackSpeedPct, Unit.h l.923–927, both moved by each haste rating update's
    // ApplyPercentModFloatVar, U l.13129–13149, in that session's equip order). After a fresh login the Player applies his items in slot
    // order (_ApplyAllItemMods P l.7792–7839) and the server's range is the sheet's to the float (2600; re-read 6 Dec 2026).
    if (MELEE_SPECS.has(key)) {
      assert.ok(f["minDamage"] !== undefined && f["maxDamage"] !== undefined, "the fixture lacks the weapon's damage: node tools/parity-character.ts read " + key);
      assert.ok(Math.abs(s.mainHand!.minDamage - f["minDamage"]!) < 0.01, `min damage: ours ${s.mainHand!.minDamage}, the server's ${f["minDamage"]}`);
      assert.ok(Math.abs(s.mainHand!.maxDamage - f["maxDamage"]!) < 0.01, `max damage: ours ${s.mainHand!.maxDamage}, the server's ${f["maxDamage"]}`);
    }
  });
}
