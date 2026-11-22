// Makes src/generated/characters.json: what the character sheets (src/engine/character/sheet.ts) need,
// from AzerothCore's world database and the client's DBCs (stage S0 of the real characters,
// docs/superpowers/specs/2026-11-22-character-sheets-s0-design.md). Run after a fresh checkout, like
// the other generated files:
//   node tools/character-data.ts
// Sources: acore_world player_class_stats, player_race_stats, item_template; ItemSet.dbc,
// TalentTab.dbc, Talent.dbc, GlyphProperties.dbc, the gt*.dbc tables, Spell.dbc (SpellRecords);
// mod-playerbots' premade builds (.pb-build/modules/mod-playerbots/conf/playerbots.conf.dist).

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { ClientArchives } from "../src/gateway/ClientArchives.ts";
import { Dbc } from "../src/data/Dbc.ts";
import { loadGatewayConfig } from "../src/gateway/config.ts";
import { ClientFiles } from "../src/gateway/ClientFiles.ts";
import { SpellRecords } from "../src/gateway/SpellRecords.ts";
import { allSheetEntries, ENHANCEMENTS } from "../src/training/Gear.ts";
import { CHILL_OF_THE_THRONE, CLASS_IDS, CLASS_PASSIVES, FORM_PASSIVES, KITS, LEADER_OF_THE_PACK, RACIALS, RAID_BUFFS, SCRIPT_TRIGGERS, SPECS } from "../src/engine/character/specs.ts";

const OUT = "src/generated/characters.json";
const PREMADE = ".pb-build/modules/mod-playerbots/conf/playerbots.conf.dist";
/** The gt tables' rows per class or rating (GT_MAX_LEVEL) and ratings per class (GT_MAX_RATING). */
const GT_MAX_LEVEL = 100, GT_MAX_RATING = 32, LEVEL = 80;

function query(sql: string): string[][] {
  const out = execFileSync("docker", ["exec", "wotlk-browser-ac-database", "sh", "-c",
    `mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -B -N acore_world -e '${sql.replace(/'/g, "'\\''")}' 2>/dev/null`], { encoding: "utf8" });
  return out.split("\n").filter((line) => line.length).map((line) => line.split("\t"));
}

const config = loadGatewayConfig();
const archives = await ClientArchives.open(config.clientDirectory, "enGB");
const dbc = (file: string): Dbc => {
  const bytes = archives.read(`DBFilesClient\\${file}`);
  if (!bytes) throw new Error(`the client has no ${file}`);
  return new Dbc(bytes, file);
};

// ---- base stats (ObjectMgr.cpp l.4765, l.4791) ----
const classes: Record<string, { id: number; hp: number; mana: number; stats: number[] }> = {};
const byId = new Map(Object.entries(CLASS_IDS).map(([cls, id]) => [id, cls]));
for (const [cls, , hp, mana, ...stats] of query(`SELECT Class, Level, BaseHP, BaseMana, Strength, Agility, Stamina, Intellect, Spirit FROM player_class_stats WHERE Level=${LEVEL}`)) {
  const name = byId.get(Number(cls));
  if (name) classes[name] = { id: Number(cls), hp: Number(hp), mana: Number(mana), stats: stats.map(Number) };
}
const races: Record<number, number[]> = {};
for (const [race, ...stats] of query("SELECT Race, Strength, Agility, Stamina, Intellect, Spirit FROM player_race_stats")) races[Number(race)] = stats.map(Number);

// ---- talents and glyphs: the premade builds ----
const premade = readFileSync(PREMADE, "utf8");
const option = (key: string): string => {
  const m = premade.match(new RegExp(`^Playerbots\\.${key.replace(/\./g, "\\.")}\\s*=\\s*(.*)$`, "m"));
  if (!m) throw new Error(`${PREMADE} has no ${key}`);
  return m[1]!.trim();
};
const tabs = dbc("TalentTab.dbc"), talents = dbc("Talent.dbc"), glyphProperties = dbc("GlyphProperties.dbc");
/** A class's talents per tab page, each page sorted by row then column (PlayerbotAIConfig::ParseTempTalentsOrder). */
function talentPages(classId: number): { ranks: number[] }[][] {
  const pageOf = new Map<number, number>();
  for (let row = 0; row < tabs.recordCount; row++) if (tabs.u32(row, 20) & (1 << (classId - 1))) pageOf.set(tabs.u32(row, 0), tabs.u32(row, 22));
  const pages: { row: number; col: number; ranks: number[] }[][] = [[], [], []];
  for (let row = 0; row < talents.recordCount; row++) {
    const page = pageOf.get(talents.u32(row, 1));
    if (page === undefined) continue;
    const ranks: number[] = [];
    for (let f = 4; f <= 12; f++) { const spell = talents.u32(row, f); if (spell) ranks.push(spell); }
    pages[page]!.push({ row: talents.u32(row, 2), col: talents.u32(row, 3), ranks });
  }
  for (const page of pages) page.sort((a, b) => a.row - b.row || a.col - b.col);
  return pages;
}
// A glyph item teaches a spell whose effect 74 (APPLY_GLYPH) names the GlyphProperties row.
const glyphItems = new Map<number, number>();
const specs: Record<string, { name: string; link: string; talents: number[]; glyphs: number[] }> = {};
const allGlyphItems = new Set<number>();
for (const [key, def] of Object.entries(SPECS)) {
  const classId = CLASS_IDS[key.split(":")[0]!]!;
  for (const item of option(`PremadeSpecGlyph.${classId}.${def.premade}`).split(",").map(Number)) allGlyphItems.add(item);
}
for (const [entry, spell] of query(`SELECT entry, spellid_1 FROM item_template WHERE entry IN (${[...allGlyphItems].join(",")})`)) glyphItems.set(Number(entry), Number(spell));
const records = new SpellRecords(new ClientFiles(config.clientDirectory));
const learnRecords = await records.records("enGB", [...glyphItems.values()]);
const glyphOfLearn = new Map<number, number>();
for (const r of learnRecords) {
  const apply = r.text.effects.find((e) => e.effect === 74);
  if (!apply) throw new Error(`spell ${r.id} teaches no glyph`);
  const row = glyphProperties.row(apply.miscValue);
  if (row === undefined) throw new Error(`no GlyphProperties ${apply.miscValue}`);
  glyphOfLearn.set(r.id, glyphProperties.u32(row, 1));
}
for (const [key, def] of Object.entries(SPECS)) {
  const classId = CLASS_IDS[key.split(":")[0]!]!;
  const name = option(`PremadeSpecName.${classId}.${def.premade}`);
  const link = option(`PremadeSpecLink.${classId}.${def.premade}.${LEVEL}`);
  const pages = talentPages(classId);
  const chosen: number[] = [];
  link.split("-").forEach((digits, page) => {
    [...digits].forEach((digit, i) => {
      const rank = Number(digit);
      if (!rank) return;
      const talent = pages[page]![i];
      if (!talent || !talent.ranks[rank - 1]) throw new Error(`${key}: talent ${page}/${i} has no rank ${rank}`);
      chosen.push(talent.ranks[rank - 1]!);
    });
  });
  const glyphs = option(`PremadeSpecGlyph.${classId}.${def.premade}`).split(",").map(Number).map((item) => {
    const learn = glyphItems.get(item);
    const glyph = learn === undefined ? undefined : glyphOfLearn.get(learn);
    if (glyph === undefined) throw new Error(`${key}: glyph item ${item} has no glyph`);
    return glyph;
  });
  specs[key] = { name, link, talents: chosen, glyphs };
}

// ---- items (Player::_ApplyItemBonuses, Player.cpp l.6804) ----
const entries = allSheetEntries();
const stat = (n: number) => [`stat_type${n}`, `stat_value${n}`];
const items: Record<number, { name: string; armor: number; block: number; stats: [number, number][]; itemset: number; equip: number[]; inventoryType: number; cls: number; subclass: number; damage: [number, number]; delay: number; sockets: number[]; socketBonus: number; bonusArmor: number }> = {};
const columns = ["entry", "name", "armor", "block", "itemset", "InventoryType", "class", "subclass", "dmg_min1", "dmg_max1", "delay",
  ...Array.from({ length: 10 }, (_, i) => stat(i + 1)).flat(), ...Array.from({ length: 5 }, (_, i) => [`spellid_${i + 1}`, `spelltrigger_${i + 1}`]).flat(), "socketColor_1", "socketColor_2", "socketColor_3", "socketBonus", "ArmorDamageModifier"];
for (const row of query(`SELECT ${columns.join(",")} FROM item_template WHERE entry IN (${entries.join(",")})`)) {
  const v = row.map((cell) => (cell === "NULL" ? "0" : cell));
  const n = (i: number) => Number(v[i]);
  const stats: [number, number][] = [];
  for (let i = 0; i < 10; i++) if (n(11 + 2 * i + 1)) stats.push([n(11 + 2 * i), n(11 + 2 * i + 1)]);
  const equip: number[] = [];
  for (let i = 0; i < 5; i++) if (n(31 + 2 * i) && n(31 + 2 * i + 1) === 1) equip.push(n(31 + 2 * i)); // ITEM_SPELLTRIGGER_ON_EQUIP
  items[n(0)] = { name: v[1]!, armor: n(2), block: n(3), itemset: n(4), inventoryType: n(5), cls: n(6), subclass: n(7), damage: [n(8), n(9)], delay: n(10), stats, equip,
    sockets: [n(41), n(42), n(43)].filter(Boolean), socketBonus: n(44), bonusArmor: n(45) };
}
for (const entry of entries) if (!items[entry]) throw new Error(`item_template has no ${entry}`);

// ---- item sets (ItemSet.dbc: items 18–34, spells 35–42, thresholds 43–50; Item.cpp l.33) ----
const sets = dbc("ItemSet.dbc");
const itemSets: Record<number, { items: number[]; bonuses: [number, number][] }> = {};
for (const id of new Set(Object.values(items).map((i) => i.itemset).filter(Boolean))) {
  const row = sets.row(id);
  if (row === undefined) throw new Error(`no ItemSet ${id}`);
  const setItems: number[] = [];
  for (let f = 18; f <= 34; f++) if (sets.u32(row, f)) setItems.push(sets.u32(row, f));
  const bonuses: [number, number][] = [];
  for (let i = 0; i < 8; i++) if (sets.u32(row, 35 + i)) bonuses.push([sets.u32(row, 43 + i), sets.u32(row, 35 + i)]);
  itemSets[id] = { items: setItems, bonuses };
}

// ---- the gt tables' level-80 values (Player.cpp l.5284–5384) ----
const gtValue = (file: string, index: number, field = 0): number => {
  const table = dbc(file);
  if (index >= table.recordCount) throw new Error(`${file} has no row ${index}`);
  return table.f32(index, field);
};
const classIds = Object.values(CLASS_IDS);
const ratingScalar = dbc("gtOCTClassCombatRatingScalar.dbc");
const scalarById = (id: number): number => { const row = ratingScalar.row(id); if (row === undefined) throw new Error(`no gtOCTClassCombatRatingScalar ${id}`); return ratingScalar.f32(row, 1); };
const gt = {
  combatRatings: Array.from({ length: GT_MAX_RATING }, (_, cr) => gtValue("gtCombatRatings.dbc", cr * GT_MAX_LEVEL + LEVEL - 1)),
  meleeCritBase: Object.fromEntries(classIds.map((c) => [c, gtValue("gtChanceToMeleeCritBase.dbc", c - 1)])),
  meleeCrit: Object.fromEntries(classIds.map((c) => [c, gtValue("gtChanceToMeleeCrit.dbc", (c - 1) * GT_MAX_LEVEL + LEVEL - 1)])),
  spellCritBase: Object.fromEntries(classIds.map((c) => [c, gtValue("gtChanceToSpellCritBase.dbc", c - 1)])),
  spellCrit: Object.fromEntries(classIds.map((c) => [c, gtValue("gtChanceToSpellCrit.dbc", (c - 1) * GT_MAX_LEVEL + LEVEL - 1)])),
  regenMPPerSpt: Object.fromEntries(classIds.map((c) => [c, gtValue("gtRegenMPPerSpt.dbc", (c - 1) * GT_MAX_LEVEL + LEVEL - 1)])),
  // "gtOCTClassCombatRatingScalarStore.dbc starts with 1, CombatRating with zero, so cr+1" (Player.cpp l.5375)
  ratingScalar: Object.fromEntries(classIds.map((c) => [c, Array.from({ length: GT_MAX_RATING }, (_, cr) => scalarById((c - 1) * GT_MAX_RATING + cr + 1))])),
};

// ---- gems and enchants (Gear.ts ENHANCEMENTS): their SpellItemEnchantment rows ----
// SpellItemEnchantment.dbc: 2–4 effect type, 5–7 amount (min), 11–13 argument (an ItemModType, a
// school, a spell). GemProperties.dbc: 1 its enchant, 4 its colour (1 meta, 2 red, 4 yellow, 8 blue).
const enchantDbc = dbc("SpellItemEnchantment.dbc"), gemDbc = dbc("GemProperties.dbc"), spellNames = dbc("Spell.dbc");
const sqlString = (text: string) => `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
const gemNames = new Set<string>(), enchantNames = new Set<string>();
for (const e of Object.values(ENHANCEMENTS)) { gemNames.add(e.meta); gemNames.add(e.gem); for (const name of Object.values(e.enchants)) enchantNames.add(name); }
const gems: Record<string, { enchant: number; color: number }> = {};
for (const [name, props] of query(`SELECT name, GemProperties FROM item_template WHERE name IN (${[...gemNames].map(sqlString).join(",")}) AND GemProperties > 0`)) {
  const row = gemDbc.row(Number(props));
  if (row === undefined) throw new Error(`no GemProperties ${props} for ${name}`);
  gems[name!] = { enchant: gemDbc.u32(row, 1), color: gemDbc.u32(row, 4) };
}
for (const name of gemNames) if (!gems[name]) throw new Error(`no gem "${name}" in item_template`);
// An enchant's name: an enchanting or runeforging spell of that name (SPELL_EFFECT_ENCHANT_ITEM 53), or an
// item of that name (an arcanum, inscription, leg armour, spellthread, kit, scope) whose spell enchants.
const enchantOfSpell = (row: number): number | undefined => { for (let e = 0; e < 3; e++) if (spellNames.u32(row, 71 + e) === 53) return spellNames.u32(row, 110 + e); return undefined; };
const enchants: Record<string, number> = {};
for (let row = 0; row < spellNames.recordCount; row++) {
  const name = spellNames.localized(row, 136, "enGB");
  if (!enchantNames.has(name) || enchants[name]) continue;
  const id = enchantOfSpell(row);
  if (id) enchants[name] = id;
}
const byItem = [...enchantNames].filter((name) => !enchants[name]);
if (byItem.length) for (const [name, spell] of query(`SELECT name, spellid_1 FROM item_template WHERE name IN (${byItem.map(sqlString).join(",")})`)) {
  const row = spellNames.row(Number(spell));
  const id = row === undefined ? undefined : enchantOfSpell(row);
  if (id) enchants[name!] = id;
}
for (const name of enchantNames) if (!enchants[name]) throw new Error(`no enchant "${name}" (neither an enchanting spell nor an item)`);
const enchantIds = new Set<number>([...Object.values(enchants), ...Object.values(gems).map((g) => g.enchant), ...Object.values(items).map((i) => i.socketBonus).filter(Boolean)]);
const enchantments: Record<number, { name: string; effects: { type: number; amount: number; arg: number }[] }> = {};
for (const id of enchantIds) {
  const row = enchantDbc.row(id);
  if (row === undefined) throw new Error(`no SpellItemEnchantment ${id}`);
  const effects = [0, 1, 2].map((i) => ({ type: enchantDbc.u32(row, 2 + i), amount: enchantDbc.u32(row, 5 + i) | 0, arg: enchantDbc.u32(row, 11 + i) })).filter((e) => e.type !== 0);
  enchantments[id] = { name: enchantDbc.localized(row, 14, "enGB"), effects };
}
const enhancements: Record<string, { meta: { enchant: number; color: number }; gem: { enchant: number; color: number }; enchants: Record<number, number> }> = {};
for (const [key, e] of Object.entries(ENHANCEMENTS))
  enhancements[key] = { meta: gems[e.meta]!, gem: gems[e.gem]!, enchants: Object.fromEntries(Object.entries(e.enchants).map(([slot, name]) => [slot, enchants[name]!])) };

// ---- the passive spells' effects ----
const spellIds = new Set<number>([...RAID_BUFFS, CHILL_OF_THE_THRONE, ...Object.values(RACIALS).flat(), LEADER_OF_THE_PACK.aura, ...Object.values(SCRIPT_TRIGGERS).flat(), ...Object.values(CLASS_PASSIVES).flat(),
  ...Object.values(FORM_PASSIVES).flatMap((f) => [...f.spells, ...(f.heartOfTheWild ? [f.heartOfTheWild] : [])])]);
for (const def of Object.values(SPECS)) for (const id of def.self) spellIds.add(id);
// The kits' spells (stage S1): their cast fields too.
const kitIds = new Set(Object.values(KITS).flat());
for (const id of kitIds) spellIds.add(id);
for (const s of Object.values(specs)) for (const id of [...s.talents, ...s.glyphs]) spellIds.add(id);
for (const set of Object.values(itemSets)) for (const [, spell] of set.bonuses) spellIds.add(spell);
for (const item of Object.values(items)) for (const spell of item.equip) spellIds.add(spell);
// An enchant's equip spell (ITEM_ENCHANTMENT_TYPE_EQUIP_SPELL 3).
for (const e of Object.values(enchantments)) for (const x of e.effects) if (x.type === 3 && x.arg) spellIds.add(x.arg);
interface SpellOut {
  name: string; rank: string;
  /** Attributes (SPELL_ATTR0), the shapeshift masks it needs and forbids, the equipped item it needs (class -1: none). */
  attributes: number; stances: number; stancesNot: number; itemClass: number; itemSubclassMask: number; itemInventoryMask: number;
  icon: number; family: number; familyFlags: [number, number, number]; school: number;
  /** `i`: the effect's index (0–2), which spell modifiers name (SPELLMOD_EFFECT1/2/3). `points` is the
   * smallest value (BasePoints + 1 when DieSides > 0); a roll adds 0 … dieSides − 1 (SpellEffectInfo::CalcValue). */
  effects: { i: number; effect: number; aura: number; points: number; dieSides: number; perLevel: number; bonusMultiplier: number; target: number; misc: number; miscB: number; trigger: number; amplitude: number; classMask: [number, number, number] }[];
  /** A kit spell's cast fields (stage S1); absent for passive spells. */
  cast?: { castTime: number; recovery: number; categoryRecovery: number; category: number; gcdCategory: number; gcd: number; duration: number; maxDuration: number;
    powerType: number; manaCost: number; manaCostPct: number; range: number; speed: number; dmgClass: number; attributesEx: number[]; baseLevel: number; spellLevel: number; maxLevel: number; stackAmount: number };
}
const spells: Record<number, SpellOut> = {};
// Spell.dbc (3.3.5a 12340): 4 Attributes, 12 Stances, 14 StancesNot, 68 EquippedItemClass, 69 its
// subclass mask, 70 its inventory type mask, 71–73 Effect, 74–76 DieSides, 80–82 BasePoints, 95–97
// ApplyAuraName, 98–100 Amplitude, 110–112 MiscValue, 113–115 MiscValueB, 116–118 TriggerSpell,
// 122–130 EffectSpellClassMask, 133 SpellIconID, 208 SpellFamilyName, 209–211 SpellFamilyFlags, 225 SchoolMask.
// For the kits (S1): 1 Category, 5–11 AttributesEx1–7, 28 CastingTimeIndex (SpellCastTimes.dbc 1: ms),
// 29 RecoveryTime, 30 CategoryRecoveryTime, 37 maxLevel, 38 baseLevel, 39 spellLevel, 40 DurationIndex
// (SpellDuration.dbc 1 base, 3 max), 41 powerType, 42 manaCost, 46 rangeIndex (SpellRange.dbc 3: max
// hostile), 47 speed, 49 StackAmount, 77–79 EffectRealPointsPerLevel, 86–88 EffectImplicitTargetA, 204
// ManaCostPercentage, 205 StartRecoveryCategory, 206 StartRecoveryTime, 213 DmgClass, 229–231
// EffectBonusMultiplier.
const spellDbc = dbc("Spell.dbc");
const castTimes = dbc("SpellCastTimes.dbc"), durations = dbc("SpellDuration.dbc"), spellRanges = dbc("SpellRange.dbc");
const names = new Map((await records.records("enGB", [...spellIds])).map((r) => [r.id, { name: r.name, rank: r.rank ?? "" }]));
for (const id of spellIds) {
  const row = spellDbc.row(id);
  if (row === undefined) continue;
  const u = (f: number) => spellDbc.u32(row, f), i32 = (f: number) => u(f) | 0;
  const effects: SpellOut["effects"] = [];
  for (let e = 0; e < 3; e++) {
    if (!u(71 + e)) continue;
    // AzerothCore's amount: basePoints + 1 when dieSides is 1 (the client's DBC stores one less).
    effects.push({ i: e, effect: u(71 + e), aura: u(95 + e), points: i32(80 + e) + (i32(74 + e) > 0 ? 1 : 0), dieSides: i32(74 + e), perLevel: spellDbc.f32(row, 77 + e),
      bonusMultiplier: spellDbc.f32(row, 229 + e), target: u(86 + e), misc: i32(110 + e), miscB: i32(113 + e), trigger: u(116 + e), amplitude: u(98 + e), classMask: [u(122 + 3 * e), u(123 + 3 * e), u(124 + 3 * e)] });
  }
  spells[id] = {
    name: names.get(id)?.name ?? "", rank: names.get(id)?.rank ?? "",
    attributes: u(4), stances: u(12), stancesNot: u(14), itemClass: i32(68), itemSubclassMask: i32(69), itemInventoryMask: i32(70),
    icon: u(133), family: u(208), familyFlags: [u(209), u(210), u(211)], school: u(225), effects,
  };
  if (kitIds.has(id)) {
    const cast = castTimes.row(u(28)), duration = durations.row(u(40)), range = spellRanges.row(u(46));
    spells[id]!.cast = {
      castTime: cast === undefined ? 0 : castTimes.i32(cast, 1), recovery: u(29), categoryRecovery: u(30), category: u(1), gcdCategory: u(205), gcd: u(206),
      duration: duration === undefined ? 0 : durations.i32(duration, 1), maxDuration: duration === undefined ? 0 : durations.i32(duration, 3),
      powerType: i32(41), manaCost: u(42), manaCostPct: u(204), range: range === undefined ? 0 : spellRanges.f32(range, 3), speed: spellDbc.f32(row, 47),
      dmgClass: u(213), attributesEx: [5, 6, 7, 8, 9, 10, 11].map(u), baseLevel: u(38), spellLevel: u(39), maxLevel: u(37), stackAmount: u(49),
    };
  }
}
// Spells only the server has (AzerothCore's spell_dbc, e.g. 72958 "Shaman T10 shoulder visual").
const missing = [...spellIds].filter((id) => !spells[id]);
if (missing.length) {
  const cols = [1, 2, 3].flatMap((i) => [`Effect_${i}`, `EffectAura_${i}`, `EffectBasePoints_${i}`, `EffectDieSides_${i}`, `EffectMiscValue_${i}`, `EffectTriggerSpell_${i}`, `EffectAuraPeriod_${i}`]);
  for (const row of query(`SELECT ID, Name_Lang_enUS, ${cols.join(",")} FROM spell_dbc WHERE ID IN (${missing.join(",")})`)) {
    const n = (i: number) => Number(row[i]);
    spells[n(0)] = {
      name: row[1]!, rank: "", attributes: 0, stances: 0, stancesNot: 0, itemClass: -1, itemSubclassMask: 0, itemInventoryMask: 0, icon: 0, family: 0, familyFlags: [0, 0, 0], school: 1,
      effects: [0, 1, 2].map((i) => ({ i, effect: n(2 + 7 * i), aura: n(3 + 7 * i), points: n(4 + 7 * i) + (n(5 + 7 * i) > 0 ? 1 : 0), misc: n(6 + 7 * i), miscB: 0, trigger: n(7 + 7 * i), amplitude: n(8 + 7 * i), dieSides: n(5 + 7 * i), perLevel: 0, bonusMultiplier: 1, target: 0, classMask: [0, 0, 0] as [number, number, number] })).filter((e) => e.effect !== 0),
    };
  }
}
for (const id of spellIds) if (!spells[id]) throw new Error(`neither Spell.dbc nor spell_dbc has ${id}`);
// AzerothCore's coefficients and threat for the kits (U l.8628–8660: spell_bonus_data before the
// effect's BonusMultiplier; TM l.716–727: spell_threat's pctMod).
const kitList = [...kitIds].join(",");
const spellBonus: Record<number, { direct: number; dot: number; ap: number; apDot: number }> = {};
for (const [entry, direct, dot, ap, apDot] of query(`SELECT entry, direct_bonus, dot_bonus, ap_bonus, ap_dot_bonus FROM spell_bonus_data WHERE entry IN (${kitList})`))
  spellBonus[Number(entry)] = { direct: Number(direct), dot: Number(dot), ap: Number(ap), apDot: Number(apDot) };
const spellThreat: Record<number, number> = {};
for (const [entry, pct] of query(`SELECT entry, pctMod FROM spell_threat WHERE entry IN (${kitList})`)) spellThreat[Number(entry)] = Number(pct);

writeFileSync(OUT, `${JSON.stringify({
  source: `node tools/character-data.ts: acore_world (player_class_stats, player_race_stats, item_template), the client's DBCs (ItemSet, TalentTab, Talent, GlyphProperties, gt*, Spell, spell_bonus_data, spell_threat), ${PREMADE}`,
  level: LEVEL, classes, races, specs, items, itemSets, gt, spells, enchantments, enhancements, spellBonus, spellThreat,
}, null, 1)}\n`);
console.log(`wrote ${OUT}: ${Object.keys(classes).length} classes, ${Object.keys(specs).length} specs, ${Object.keys(items).length} items, ${Object.keys(itemSets).length} sets, ${Object.keys(spells).length} spells`);
