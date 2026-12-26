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
import { allSheetEntries, AMMO, ENHANCEMENTS } from "../src/training/Gear.ts";
import { CLASS_RACES } from "../src/training/Looks.ts";
import { CHILL_OF_THE_THRONE, CLASS_IDS, CLASS_PASSIVES, DRUID_S3A_DATA, FORM_PASSIVES, HELLSCREAMS_WARSONG, INTERRUPT, KITS, LEADER_OF_THE_PACK, SURVIVAL_OF_THE_FITTEST, MASTER_SHAPESHIFTER, PET_KINDS, RACIALS, RAID_BUFFS, RAID_CARRY, REFERENCE_SPELLS, SCRIPT_TRIGGERS, SPECS, STANCE_SPELLS, STRENGTH_OF_WRYNN } from "../src/engine/character/specs.ts";
import { AURA_CASTS, DUMMY_CASTS, PERIODIC_DUMMY_CASTS, EFFECT_CASTS, SCHOOL_DMG_CASTS, DISPEL_CASTS, SCRIPT_CASTS, SCRIPT_ITEMS, SCRIPT_READS, SELF_RES, REINCARNATION, SPIRIT_OF_REDEMPTION, SCRIPT_RANK_CHAINS, SHAPESHIFT_CASTS, HIT_CASTS, SPECIFIC_MOD_CASTS, EFFECT_DUMMY_CASTS } from "../src/engine/spells/scripts/casts.ts";
import { CROWD_CONTROL_CASTS, MODULE_CASTS, MODULE_DAMAGE, MODULE_DEBUFFS, MODULE_INSTANTS } from "../src/engine/bosses/casts.ts";
import { MODULE_ENTRIES, REFERENCE_ENTRIES } from "../src/engine/bosses/entries.ts";
import { BLESSING_TARGET, BUFF_AURAS, CAST_BUFF_MIN_MS, CHOICE_DEFAULTS, DAMAGE_AURAS, DAMAGE_EFFECTS, DEBUFF_AURAS, DEFERRED, ENEMY_TARGET, HAND_PROVIDERS, JUDGEMENT_DEBUFFS, PARTY_TARGETS, HEROISM, EXHAUSTION, SATED, FOCUS_MAGIC,
  CONTROL_AURAS, PERIODIC_ENERGIZE, RAID_TARGETS, SINGLE_ALLY_TARGET, SUMMON, type Provision, type ProvisionChoice, type ProvisionNote } from "../src/engine/character/providers.ts";
import { SPELL_SPECIFIC, spellSpecificOf } from "../src/engine/spells/spellSpecific.ts";
import { activeRanks, charmAlternatives, charmCastTime, prepareCharmAISpells, CHARM_PREMADES, type CharmLookup, type CharmRecord, type CharmSlot, type CharmSlots } from "../src/engine/charm.ts";
import { checkShapeshiftWith } from "../src/engine/spells/shapeshift.ts";
import { GUARDIAN_KINDS } from "../src/engine/character/guardianKinds.ts";
import { FISH_FEAST, FLASK, POTION_ITEM } from "../src/engine/character/consumables.ts";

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

// `node tools/character-data.ts casts`: the boss modules' casts alone, from the client's Spell.dbc, into the file there is (no database).
function moduleCastRecords(spellDbc: Dbc) {
  const out: Record<number, { name: string; school: number; preventionType: number; interruptFlags: number; channelInterruptFlags: number; dispel: number;
    attributes: number; attributesEx: number[]; effects: { effect: number; aura: number; target: number; targetB: number }[] }> = {};
  for (const id of [...MODULE_CASTS, ...MODULE_INSTANTS, ...MODULE_DEBUFFS, ...CROWD_CONTROL_CASTS]) {
    const row = spellDbc.row(id);
    if (row === undefined) throw new Error(`module cast ${id} (bosses/casts.ts) is not in Spell.dbc`);
    out[id] = { name: spellDbc.localized(row, 136, "enGB"), school: spellDbc.u32(row, 225), preventionType: spellDbc.u32(row, 214),
      interruptFlags: spellDbc.u32(row, 31), channelInterruptFlags: spellDbc.u32(row, 33), dispel: spellDbc.u32(row, 2), attributes: spellDbc.u32(row, 4),
      attributesEx: [5, 6, 7, 8, 9, 10, 11].map((f) => spellDbc.u32(row, f)),
      effects: [0, 1, 2].filter((e) => spellDbc.u32(row, 71 + e) !== 0).map((e) => ({ effect: spellDbc.u32(row, 71 + e), aura: spellDbc.u32(row, 95 + e), target: spellDbc.u32(row, 86 + e), targetB: spellDbc.u32(row, 89 + e) })) };
  }
  return out;
}

if (process.argv[2] === "casts") {
  const data = JSON.parse(readFileSync(OUT, "utf8"));
  data.moduleCasts = moduleCastRecords(dbc("Spell.dbc"));
  writeFileSync(OUT, `${JSON.stringify(data, null, 1)}\n`);
  console.log(`${OUT}: ${Object.keys(data.moduleCasts).length} module casts`);
  process.exit(0);
}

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
const specs: Record<string, { name: string; link: string; talents: number[]; glyphs: number[]; known?: number[] }> = {};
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
  const glyphs = option(`PremadeSpecGlyph.${classId}.${def.premade}`).split(",").map(Number).map((of) => def.glyphItems?.[of] ?? of).map((item) => {
    const learn = glyphItems.get(item);
    const glyph = learn === undefined ? undefined : glyphOfLearn.get(learn);
    if (glyph === undefined) throw new Error(`${key}: glyph item ${item} has no glyph`);
    return glyph;
  });
  specs[key] = { name, link, talents: chosen, glyphs };
}
// A talent spell's rank in Talent.dbc's rank columns, and each chain by its first rank, for spell_proc's and
// spell_script_names' negative ids (SM l.2070–2090, 2110–2193). A talent of one rank has no chain
// (SpellMgr::LoadSpellTalentRanks, SM l.1241–1252: no last rank above the first), so GetSpellRank gives 0 for it.
const talentRank = new Map<number, number>(), chains = new Map<number, number[]>();
for (const classId of Object.values(CLASS_IDS)) for (const page of talentPages(classId)) for (const t of page) {
  t.ranks.forEach((spell, i) => talentRank.set(spell, i + 1));
  if (t.ranks.length > 1) chains.set(t.ranks[0]!, t.ranks);
}
// spell_ranks (SpellMgr::LoadSpellRanks, SM l.1291): the other chains (Living Bomb 44457 → 55359 → 55360, …); a
// chain of fewer than 2 ranks is dropped (SM l.1346–1351).
const rankRows = new Map<number, number[]>();
for (const [first, spell, rank] of query("SELECT first_spell_id, spell_id, `rank` FROM spell_ranks ORDER BY first_spell_id, `rank`")) {
  const chain = rankRows.get(Number(first)) ?? chains.get(Number(first)) ?? [];
  chain[Number(rank) - 1] = Number(spell);
  rankRows.set(Number(first), chain);
}
for (const [first, chain] of rankRows) if (chain.length > 1) chains.set(first, chain);
const chainOfSpell = new Map<number, number[]>();
for (const chain of chains.values()) for (const spell of chain) chainOfSpell.set(spell, chain);

// ---- items (Player::_ApplyItemBonuses, Player.cpp l.6804) ----
// The sheets' items and the premades' ammunition (Gear.ts AMMO, S8a1 Task 1: the sheet reads its damage).
const entries = [...new Set([...allSheetEntries(), ...Object.values(AMMO)])];
const stat = (n: number) => [`stat_type${n}`, `stat_value${n}`];
const items: Record<number, { name: string; armor: number; block: number; stats: [number, number][]; itemset: number; equip: number[]; onHit: number[]; inventoryType: number; cls: number; subclass: number; damage: [number, number]; delay: number; damageType: number; damage2: [number, number]; sockets: number[]; socketBonus: number; bonusArmor: number; flags: number; maxCount: number; itemLimitCategory: number; resist: number[] }> = {};
const columns = ["entry", "name", "armor", "block", "itemset", "InventoryType", "class", "subclass", "dmg_min1", "dmg_max1", "delay",
  ...Array.from({ length: 10 }, (_, i) => stat(i + 1)).flat(), ...Array.from({ length: 5 }, (_, i) => [`spellid_${i + 1}`, `spelltrigger_${i + 1}`]).flat(), "socketColor_1", "socketColor_2", "socketColor_3", "socketBonus", "ArmorDamageModifier", "dmg_type1", "dmg_min2", "dmg_max2",
  // For the premades' unique-equip check (tests/gear-unique.test.ts): Player::CanEquipUniqueItem (Player.cpp l.14202 the flag, l.14210
  // the limit category) and Player::CanTakeMoreSimilarItems (PlayerStorage.cpp l.818–828, maxcount).
  "Flags", "maxcount", "ItemLimitCategory",
  // The items' resistances, BASE_VALUE of UNIT_MOD_RESISTANCE_START + school (Player::_ApplyItemBonuses P l.7060–7076; charmed runners
  // Task 7: sheet.ts resistances), holy … arcane.
  "holy_res", "fire_res", "nature_res", "frost_res", "shadow_res", "arcane_res"];
for (const row of query(`SELECT ${columns.join(",")} FROM item_template WHERE entry IN (${entries.join(",")})`)) {
  const v = row.map((cell) => (cell === "NULL" ? "0" : cell));
  const n = (i: number) => Number(v[i]);
  const stats: [number, number][] = [];
  for (let i = 0; i < 10; i++) if (n(11 + 2 * i + 1)) stats.push([n(11 + 2 * i), n(11 + 2 * i + 1)]);
  const equip: number[] = [];
  // ITEM_SPELLTRIGGER_ON_EQUIP; a negative spell id (Shadowmourne 49623's spellid_2 −1) has no SpellInfo and is skipped
  // (Player::ApplyItemEquipSpell P l.7381–7384: GetSpellInfo null → continue).
  for (let i = 0; i < 5; i++) if (n(31 + 2 * i) > 0 && n(31 + 2 * i + 1) === 1) equip.push(n(31 + 2 * i));
  // ITEM_SPELLTRIGGER_CHANCE_ON_HIT 2 (ItemTemplate.h): an item's own on-hit spell, Player::CastItemCombatSpell P l.7476–7519 (not built:
  // a runner wearing one is refused, runner.ts checkKit; S12a2 Task 5).
  const onHit: number[] = [];
  for (let i = 0; i < 5; i++) if (n(31 + 2 * i) && n(31 + 2 * i + 1) === 2) onHit.push(n(31 + 2 * i));
  items[n(0)] = { name: v[1]!, armor: n(2), block: n(3), itemset: n(4), inventoryType: n(5), cls: n(6), subclass: n(7), damage: [n(8), n(9)], delay: n(10), stats, equip, onHit,
    sockets: [n(41), n(42), n(43)].filter(Boolean), socketBonus: n(44), bonusArmor: n(45), damageType: n(46), damage2: [n(47), n(48)],
    flags: n(49), maxCount: n(50), itemLimitCategory: n(51), resist: [n(52), n(53), n(54), n(55), n(56), n(57)] };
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
// The temporary weapon enchants put on before the pull (specs.ts SPECS imbues): SPELL_EFFECT_ENCHANT_ITEM_TEMPORARY 54's misc, by slot.
const tempEnchantOfSpell = (id: number): number => {
  const row = spellNames.row(id);
  if (row === undefined) throw new Error(`imbue ${id}: no Spell.dbc row`);
  for (let e = 0; e < 3; e++) if (spellNames.u32(row, 71 + e) === 54) return spellNames.u32(row, 110 + e);
  throw new Error(`imbue ${id}: no ENCHANT_ITEM_TEMPORARY effect`);
};
const imbuesOf: Record<string, Record<number, number>> = Object.fromEntries(Object.entries(SPECS).filter(([, s]) => s.imbues)
  .map(([key, s]) => [key, Object.fromEntries(Object.entries(s.imbues!).map(([slot, spell]) => [slot, tempEnchantOfSpell(spell)]))]));
const enchantIds = new Set<number>([...Object.values(enchants), ...Object.values(gems).map((g) => g.enchant), ...Object.values(items).map((i) => i.socketBonus).filter(Boolean),
  ...Object.values(imbuesOf).flatMap((m) => Object.values(m))]);
const enchantments: Record<number, { name: string; effects: { type: number; amount: number; arg: number }[] }> = {};
for (const id of enchantIds) {
  const row = enchantDbc.row(id);
  if (row === undefined) throw new Error(`no SpellItemEnchantment ${id}`);
  const effects = [0, 1, 2].map((i) => ({ type: enchantDbc.u32(row, 2 + i), amount: enchantDbc.u32(row, 5 + i) | 0, arg: enchantDbc.u32(row, 11 + i) })).filter((e) => e.type !== 0);
  enchantments[id] = { name: enchantDbc.localized(row, 14, "enGB"), effects };
}
const enhancements: Record<string, { meta: { enchant: number; color: number }; gem: { enchant: number; color: number }; enchants: Record<number, number>; imbues?: Record<number, number> }> = {};
for (const [key, e] of Object.entries(ENHANCEMENTS))
  enhancements[key] = { meta: gems[e.meta]!, gem: gems[e.gem]!, enchants: Object.fromEntries(Object.entries(e.enchants).map(([slot, name]) => [slot, enchants[name]!])),
    ...(imbuesOf[key] ? { imbues: imbuesOf[key] } : {}) };
for (const key of Object.keys(imbuesOf)) if (!enhancements[key]) throw new Error(`${key}: imbues without the premade's enhancements`);
// An imbue's charges (SpellItemEnchantment.dbc field 1: EffectEnchantItemTmp's SetEnchantment(…, pEnchant->charges), SE l.3294; each proc
// spends one, P l.7590–7600): the sheet carries none, so an imbue with charges is not built (a rogue's poisons have none).
for (const id of new Set(Object.values(imbuesOf).flatMap((m) => Object.values(m)))) {
  const charges = enchantDbc.u32(enchantDbc.row(id)!, 1);
  if (charges) throw new Error(`imbue enchant ${id}: ${charges} charges (P l.7590–7600) are not built`);
}

// ---- the passive spells' effects ----
const spellIds = new Set<number>([...RAID_BUFFS, CHILL_OF_THE_THRONE, ...Object.values(RACIALS).flat(), LEADER_OF_THE_PACK.aura, SURVIVAL_OF_THE_FITTEST.spell, ...Object.values(SCRIPT_TRIGGERS).flat(), ...Object.values(CLASS_PASSIVES).flat(),
  ...Object.values(FORM_PASSIVES).flatMap((f) => [...f.spells, ...(f.heartOfTheWild ? [f.heartOfTheWild] : [])]), ...Object.values(MASTER_SHAPESHIFTER.forms)]);
for (const def of Object.values(SPECS)) for (const id of def.self) spellIds.add(id);
// The ICC zone buff's ranks (src/engine/iccBuff.ts, 17 Dec 2026): every rank of both factions, so a server profile may name any; with cast
// fields (castIds below): the buff is applied as a held aura (auras.ts applyAura reads its duration).
const ICC_BUFF_RANKS = [...Object.values(STRENGTH_OF_WRYNN), ...Object.values(HELLSCREAMS_WARSONG)];
for (const id of ICC_BUFF_RANKS) spellIds.add(id);
// S5a1 Task 2's stacking tests: a second paladin aura (48943) and Improved Devotion Aura's healing aura (63514), which Task 4's provider
// table exports for good.
for (const id of [48943, 63514]) spellIds.add(id);
// S5a2 Task 6's test; S5b's provider: Fel Intelligence 57567 (spell group 1124 with Arcane Brilliance, rule 3).
spellIds.add(57567);
// S5a2 Task 6's test: Curse of the Elements' first rank 1490, Earth and Moon's partner in the rule-3 group 1101.
spellIds.add(1490);
// S5a3 Task 15: what Blessing of Sanctuary brings with it: the caster's 67480 (spell_pal_blessing_of_sanctuary PAL l.573–578) and the
// target's own Damage Reduction 68066 (spell_gen_damage_reduction_aura GEN l.2724–2728).
for (const id of [67480, 68066]) spellIds.add(id);
// Titan's Grip 46917's SPELL_EFFECT_TITAN_GRIP casts its damage reduction 49152 at learn (EffectTitanGrip SE l.6212–6229; the effect's
// misc in Spell.dbc). Its other effect, FORCE_CAST 50483 ("Titan's Grip for shields"), only lets a shield go with a two-hander.
spellIds.add(49152);
// The kits' spells, the spells their scripts cast (S1b), the specs' self buffs and, below, every spell an exported spell triggers:
// all of them get cast fields. A self buff (Frost Presence 48263, Molten Armor 43046) is a real spell: the runner refreshes it when
// cast while held (S2a2), so it carries its cast fields, but it stays out of KITS (the kit check and the human's HUD do not offer it).
const kitIds = new Set(Object.values(KITS).flat());
// bots.ts's class interrupts (specs.ts INTERRUPT): their records for the immunity checks of its table path (spells/immunity.ts).
// The reference captures' spells others cast at a character (specs.ts REFERENCE_SPELLS, stage S2b): the replay names their school.
// The druid's S3a kit as data only, ahead of its KITS tasks (specs.ts DRUID_S3A_DATA): it enables nothing. (The paladin's S6a list went
// with S6a Task 11: every spell of it is in KITS or SCRIPT_CASTS.)
const castIds = new Set<number>([...kitIds, ...Object.values(FLASK), FISH_FEAST, ...Object.values(SCRIPT_CASTS).flat(), ...Object.values(SPECS).flatMap((def) => def.self), ...Object.values(INTERRUPT).map((k) => k.spell),
  ...REFERENCE_SPELLS, ...DRUID_S3A_DATA, ...ICC_BUFF_RANKS]);
// ---- the pets (S8a2 Task 1: specs.ts PET_KINDS) ----
// A hunter pet at level 80 (Guardian::InitStatsForLevel PET l.1069–1215): pet_levelstats of creature_entry 1 for every HUNTER_PET
// (l.1117, l.1152–1177: health, armour that replaces level × 50, the create stats); speed 1.15 (l.1112–1115); BASE_ATTACK_TIME 2000 for a
// hunter's pet (l.1131–1137); weapon damage level ∓ level / 4 (l.1206–1210). Its spells:
// - the level-up spells (SpellMgr::LoadPetLevelupSpellMap SM l.2677–2721: the family's two skill lines' SkillLineAbility rows with
//   AcquireMethod SKILL_LINE_ABILITY_LEARNED_ON_SKILL_LEARN 2 and a SpellLevel; Pet::InitLevelupSpellsForLevel PET l.1948–1965 learns
//   each at or below the level, a higher rank replacing a lower one, Pet::addSpell PET l.1794–1925): the highest rank of each chain;
// - the family's passives (sPetFamilySpellsStore, DBCStores.cpp l.448–470: passive, SpellLevel 0, AcquireMethod 2; Pet::LearnPetPassives
//   PET l.2367–2386), each cast on the pet by Pet::addSpell (l.1900–1901);
// - the talents of mod-playerbots' link (PlayerbotAIConfig::ParseTempPetTalentsOrder PBC l.1220–1262: the talents of the tabs whose
//   petTalentMask holds the family's petTalentType, Dash/Dive 2201, 2208, 2219, 2203 skipped, sorted by row then column; each digit the
//   rank).
// Its combat reach: the wolf mod-playerbots tames is a random tameable wolf (PlayerbotFactory::InitPet l.1496–1595, HunterWolfPet), whose
// displays have many combat reaches (creature_model_info, read 7 Dec 2026): 1.5, the engine's default [I].
// A SUMMON_PET (PET_KINDS `summon`, the warlock's Felhunter): its entry's pet_levelstats with mana and weapon damage (PET l.1166–1168,
// l.1213–1219), creature_template's BaseAttackTime (l.1131–1133); a Pet's combat reach is DEFAULT_COMBAT_REACH 1.5 times its scale
// (Creature::SetObjectScale CR l.3591–3606, from InitStatsForLevel PET l.1142), the scale its first model's DisplayScale (CR l.539); never its
// creature_model_info reach, which a guardian (no Pet) has (19 Dec 2026).
// A SUMMON_PET of family 0 (PET_KINDS `entryAuras`: the glyphed Water Elemental 37994, 17 Dec 2026): no CreatureFamily row, so neither level-up
// spells nor family passives; its spells are its default spells (SpellMgr::LoadPetDefaultSpells SM l.2810–2845: creature_template_spell of an
// entry without PetSpellDataId that a SUMMON or SUMMON_PET effect names; Pet::InitLevelupSpellsForLevel PET l.1967–1984 learns each whose
// SpellLevel is at most the pet's level), its passives its entry's InitStatsForLevel AddAura list (PET l.1228–1236). Its summon spell
// (`summonSpell`) is a cast spell.
const pets: Record<string, { family: number; levelStats: { health: number; armor: number; stats: number[]; mana?: number }; speedRate: number; attackTime: number; damage: [number, number];
  spells: number[]; passives: number[]; talents: number[]; autocastOff: number[]; combatReach: number; summon?: true; entry?: number; scale?: number }> = {};
{
  const files = new ClientFiles(config.clientDirectory);
  const clientTable = async (file: string): Promise<Dbc> => {
    const bytes = await files.read("enGB", `DBFilesClient\\${file}`);
    if (!bytes) throw new Error(`the client has no ${file}`);
    return new Dbc(bytes, file);
  };
  const families = await clientTable("CreatureFamily.dbc"), abilities = await clientTable("SkillLineAbility.dbc"), spellTable = dbc("Spell.dbc");
  const SPELL_ATTR0_PASSIVE = 0x40, LEARNED_ON_SKILL_LEARN = 2;
  const spellLevelOf = (id: number): number => { const row = spellTable.row(id); if (row === undefined) throw new Error(`pet spell ${id}: not in Spell.dbc`); return spellTable.u32(row, 39); };
  const isPassive = (id: number): boolean => (spellTable.u32(spellTable.row(id)!, 4) & SPELL_ATTR0_PASSIVE) !== 0;
  for (const [kind, def] of Object.entries(PET_KINDS)) {
    // Family 0 (`entryAuras`): no CreatureFamily row, no skill lines, no talent type (its talent link is refused below).
    if ((def.family === 0) !== (def.entryAuras !== undefined)) throw new Error(`pet ${kind}: entryAuras is a family-0 SUMMON_PET's`);
    if (def.entryAuras && !def.summon) throw new Error(`pet ${kind}: a family-0 pet that is no SUMMON_PET is not built`);
    const family = def.family === 0 ? undefined : families.row(def.family);
    if (def.family !== 0 && family === undefined) throw new Error(`pet ${kind}: no CreatureFamily ${def.family}`);
    const lines = family === undefined ? [] : [families.u32(family, 5), families.u32(family, 6)].filter(Boolean);
    const talentType = family === undefined ? -1 : families.u32(family, 8);
    const [stats] = query(`SELECT hp, armor, str, agi, sta, inte, spi, mana, min_dmg, max_dmg FROM pet_levelstats WHERE creature_entry=${def.levelStats} AND level=${LEVEL}`);
    if (!stats) throw new Error(`pet ${kind}: no pet_levelstats ${def.levelStats} at ${LEVEL}`);
    const [health, armor, ...rest] = stats.map(Number);
    const stat = rest.slice(0, 5), [mana, minDamage, maxDamage] = rest.slice(5) as [number, number, number];
    const levelup: number[] = [], passives: number[] = [];
    for (let row = 0; row < abilities.recordCount; row++) {
      if (!lines.includes(abilities.u32(row, 1)) || abilities.u32(row, 9) !== LEARNED_ON_SKILL_LEARN) continue;
      const id = abilities.u32(row, 2);
      if (spellTable.row(id) === undefined) continue;
      const level = spellLevelOf(id);
      if (level === 0) { if (isPassive(id) && !passives.includes(id)) passives.push(id); }
      else if (level <= LEVEL && !levelup.includes(id)) levelup.push(id);
    }
    // The highest rank of each chain (a ranked spell learned replaces its lower ranks, Pet::addSpell PET l.1866–1897).
    const spells = levelup.filter((id) => { const chain = chainOfSpell.get(id); return !chain || !chain.slice(chain.indexOf(id) + 1).some((h) => levelup.includes(h)); });
    // A family-0 pet's default spells (the block's head) and its entry's AddAura passives.
    if (def.entryAuras) {
      const [t] = query(`SELECT family, PetSpellDataId FROM creature_template WHERE entry=${def.levelStats}`);
      if (!t || Number(t[0]) !== 0) throw new Error(`pet ${kind}: creature_template ${def.levelStats} is not of family 0`);
      if (Number(t[1]) !== 0) throw new Error(`pet ${kind}: a PetSpellDataId's default spells (CreatureSpellData.dbc, SM l.2784–2802) are not built`);
      if (def.summonSpell === undefined) throw new Error(`pet ${kind}: a family-0 pet needs the spell that summons it (LoadPetDefaultSpells reads only summoned entries, SM l.2810–2825)`);
      for (const [index, spell] of query(`SELECT \`Index\`, Spell FROM creature_template_spell WHERE CreatureID=${def.levelStats} ORDER BY \`Index\``).map((r) => r.map(Number) as [number, number])) {
        if (index >= 8) throw new Error(`pet ${kind}: creature_template_spell index ${index} beyond MAX_CREATURE_SPELL_DATA_SLOT`);
        if (spell && spellLevelOf(spell) <= LEVEL) spells.push(spell);
      }
      passives.push(...def.entryAuras);
    }
    // The talent link over the tabs of the family's talent type.
    const tabIds = new Set<number>();
    if (talentType >= 0) for (let row = 0; row < tabs.recordCount; row++) if (tabs.u32(row, 21) & (1 << talentType)) tabIds.add(tabs.u32(row, 0));
    const list: { row: number; col: number; ranks: number[] }[] = [];
    for (let row = 0; row < talents.recordCount; row++) {
      if (!tabIds.has(talents.u32(row, 1)) || [2201, 2208, 2219, 2203].includes(talents.u32(row, 0))) continue;
      const ranks: number[] = [];
      for (let f = 4; f <= 12; f++) { const spell = talents.u32(row, f); if (spell) ranks.push(spell); }
      list.push({ row: talents.u32(row, 2), col: talents.u32(row, 3), ranks });
    }
    list.sort((a, b) => a.row - b.row || a.col - b.col);
    const chosen: number[] = [];
    if (def.summon && def.talentLink) throw new Error(`pet ${kind}: a summoned pet has no pet talents`);
    if (def.talentLink) [...option(def.talentLink)].forEach((digit, i) => {
      const rank = Number(digit);
      if (!rank || i >= list.length) return;
      const spell = list[i]!.ranks[rank - 1];
      if (!spell) throw new Error(`pet ${kind}: talent ${i} has no rank ${rank}`);
      chosen.push(spell);
    });
    if (def.summon) {
      const [template] = query(`SELECT t.BaseAttackTime, t.dmgschool, m.DisplayScale FROM creature_template t JOIN creature_template_model m ON m.CreatureID = t.entry AND m.Idx = 0 JOIN creature_model_info i ON i.DisplayID = m.CreatureDisplayID WHERE t.entry=${def.levelStats}`);
      if (!template) throw new Error(`pet ${kind}: no creature_template ${def.levelStats} with a model`);
      const [baseAttackTime, school, scale] = template.map(Number) as [number, number, number];
      if (school !== 0) throw new Error(`pet ${kind}: a melee school ${school} (SetMeleeDamageSchool PET l.1124–1127) is not built`);
      pets[kind] = { family: def.family, levelStats: { health: health!, armor: armor!, stats: stat, mana }, speedRate: 1.15, attackTime: baseAttackTime >= 1000 ? baseAttackTime : 2000,
        damage: [minDamage, maxDamage], spells, passives, talents: chosen, autocastOff: [...def.autocastOff], combatReach: Math.fround(1.5 * scale), scale, summon: true, entry: def.levelStats };
    } else {
    // A hunter pet's native scale (Pet::GetNativeObjectScale PET l.2502–2551, the Beast Mastery Hunter, 17 Dec 2026): CreatureFamily.dbc's
    // minScale (field 1), minScaleLevel (2), maxScale (3), maxScaleLevel (4) at the pet's level, maxScale 1 for the exotic families of its
    // switch (l.2523–2537); its combat reach is DEFAULT_COMBAT_REACH 1.5 times the scale (Creature::SetObjectScale CR l.3591–3606: a pet's).
    const f = Math.fround;
    // A hunter pet always has its CreatureFamily row (family 0 is a SUMMON_PET's, the branch above).
    const familyRow = family!;
    const minScale = families.f32(familyRow, 1), minScaleLevel = families.u32(familyRow, 2), maxScaleLevel = families.u32(familyRow, 4);
    if (!(minScale > 0)) throw new Error(`pet ${kind}: CreatureFamily ${def.family} has no minScale (the DB scale of PET l.2549–2550 is not built)`);
    const EXOTIC_MAX_1 = [38, 45, 8, 39, 34, 43, 3, 21, 32, 44, 27]; // CREATURE_FAMILY_CHIMAERA … WIND_SERPENT (SharedDefines.h l.2646–2683)
    const maxScale = EXOTIC_MAX_1.includes(def.family) ? 1 : families.f32(familyRow, 3);
    let minLevelScaleMod = LEVEL >= minScaleLevel ? f(LEVEL / minScaleLevel) : 0;
    const maxScaleMod = f(maxScaleLevel - minScaleLevel);
    if (minLevelScaleMod > maxScaleMod) minLevelScaleMod = maxScaleMod;
    const scaleMod = maxScaleLevel !== minScaleLevel ? f(minLevelScaleMod / maxScaleMod) : 0;
    const scale = Math.min(f(f(f(maxScale - minScale) * scaleMod) + minScale), f(maxScale));
    pets[kind] = { family: def.family, levelStats: { health: health!, armor: armor!, stats: stat }, speedRate: 1.15, attackTime: 2000, damage: [LEVEL - Math.trunc(LEVEL / 4), LEVEL + Math.trunc(LEVEL / 4)],
      spells, passives, talents: chosen, autocastOff: [...def.autocastOff], combatReach: f(1.5 * scale), scale };
    }
    for (const id of [...spells, ...passives, ...chosen]) spellIds.add(id);
    // Its non-passive spells are cast (their cast fields); the passives are its sheet's auras.
    for (const id of [...spells, ...chosen]) if (!isPassive(id)) castIds.add(id);
    // The spell that summons it (its SUMMON_PET effect, read by the script that casts it).
    if (def.summonSpell !== undefined) { spellIds.add(def.summonSpell); castIds.add(def.summonSpell); }
  }
}
// S5b Task 23: the judgements' debuffs (providers.ts JUDGEMENT_DEBUFFS), cast by keepDebuff; their procs' casts come through SCRIPT_CASTS.
for (const j of Object.values(JUDGEMENT_DEBUFFS)) castIds.add(j.debuff);
// S5b Task 24: Heroism's rule casts them (heroism.ts).
for (const id of [HEROISM, EXHAUSTION, SATED]) castIds.add(id);
// S5b Task 27: Focus Magic, a cast buff of the playbook's target (raidBuffs.ts); its return 54648 comes through SCRIPT_CASTS.
castIds.add(FOCUS_MAGIC);
// S5b Task 29: Fel Intelligence's amounts have a per-level part (castAmounts needs the spell's levels).
castIds.add(57567);
// S7a1 Task 5: the spells Aura::HandleAuraSpecificMods casts (casts.ts SPECIFIC_MOD_CASTS: the Glyph of PW:S's heal 56160).
for (const id of Object.values(SPECIFIC_MOD_CASTS).flat()) castIds.add(id);
for (const id of Object.values(HIT_CASTS).flat()) castIds.add(id);
// Charmed runners Task 1: Lady Deathwhisper's Dominate Mind 71289 and its scale aura 73261 (boss_lady_deathwhisper.cpp l.399–405,
// l.651–655) as runner auras on the charmed: their records (AOE_CHARM, +200 % damage done, +500 % healing taken; MOD_SCALE) and the
// spell_linked_spell row (−71289, −73261) that removes the scale aura with the charm (spell_linked_spell.sql l.52).
for (const id of [71289, 73261]) castIds.add(id);
// Blood-Queen Lana'thel (24 Dec 2026): Incite Terror's fear and Uncontrollable Frenzy's charm, runner auras on the raid.
for (const id of [73070, 70923]) castIds.add(id);
// Valithria Dreamwalker's clouds: Emerald Vigor, Twisted Nightmares and the harm it brings, auras of the runner's on players.
for (const id of [70873, 71941, 71940]) castIds.add(id);
// S8a2 Task 9: the spells AuraEffect::HandleAuraDummy casts (casts.ts DUMMY_CASTS: Kill Command's 34027, SAE l.5224–5243).
for (const id of Object.values(DUMMY_CASTS).flat()) castIds.add(id);
for (const id of Object.values(SCHOOL_DMG_CASTS).flat()) castIds.add(id);
// The Survival Hunter (17 Dec 2026): the spells HandlePeriodicDummyAuraTick casts (casts.ts PERIODIC_DUMMY_CASTS: Explosive Shot's 53352).
for (const id of Object.values(PERIODIC_DUMMY_CASTS).flat()) castIds.add(id);
// The spells Spell::EffectDummy casts (casts.ts EFFECT_DUMMY_CASTS: Hunger for Blood's 63848, SE l.769–776; 17 Dec 2026).
for (const id of Object.values(EFFECT_DUMMY_CASTS).flat()) castIds.add(id);
// Devour Magic's heal 19658 (casts.ts DISPEL_CASTS, SE l.2822–2832).
for (const id of Object.values(DISPEL_CASTS).flat()) castIds.add(id);
// The spells HandleAuraModShapeshift casts at a form's apply (casts.ts SHAPESHIFT_CASTS: Furor's 17099 and 17057, SAE l.2115–2151).
for (const id of Object.values(SHAPESHIFT_CASTS).flat()) castIds.add(id);
// The self-resurrection spells a dummy aura gives at death (casts.ts SELF_RES: Soulstone Resurrection's 47882, P l.12980).
for (const id of Object.values(SELF_RES)) castIds.add(id);
// Reincarnation's 21169 (casts.ts REINCARNATION, P l.12998–13000).
castIds.add(REINCARNATION.spell);
// Spirit of Redemption's form and its auras (casts.ts SPIRIT_OF_REDEMPTION, U l.13786–13823, SAE l.1425–1428, l.1914–1918).
for (const id of [SPIRIT_OF_REDEMPTION.spell, ...SPIRIT_OF_REDEMPTION.form, SPIRIT_OF_REDEMPTION.immunity]) castIds.add(id);
// The kits' summons (17 Dec 2026, src/engine/summons.ts; the shaman's totems first): every kit spell's SPELL_EFFECT_SUMMON 28, its
// SummonProperties (EffectMiscValueB; SummonProperties.dbc fields 0 Id, 1 Category, 2 Faction, 3 Type, 4 Slot, 5 Flags; Spell::EffectSummonType
// SE l.2448–2557 dispatches on Category and Type, SharedDefines.h l.3516–3555) and its creature (EffectMiscValue): creature_template's
// stats, creature_template_spell's spells by index (Creature::m_spells: a totem's GetSpell is m_spells[0], Totem.cpp l.88–111; TotemAI
// casts m_spells[0], TotemAI.cpp l.63–127), and the combat reach of its first model (creature_template_model index 0, creature_model_info;
// Totem::InitStats sets a totem's display by the owner's race, Totem.cpp l.70–71: player_totem_model's models, read 17 Dec 2026, all have
// the same reach). The creatures' spells are cast spells (their cast fields), and the closure below follows their triggers.
interface SummonCreatureOut {
  name: string; spells: number[]; combatReach: number; /** creature_model_info.BoundingRadius, unscaled. */ boundingRadius: number; scale: number; minLevel: number; maxLevel: number; faction: number; unitClass: number; type: number;
  baseAttackTime: number; rangeAttackTime: number; damageModifier: number; healthModifier: number; manaModifier: number; armorModifier: number;
  speedRun: number; aiName: string; scriptName: string;
  /** creature_template.detection_range: Creature::GetDetectionRange, GetAggroRange's base (Creature.cpp l.3475–3518; the ghouls' MoveInLineOfSight). */
  detectionRange: number;
  /** creature_template.flags_extra (CREATURE_FLAG_EXTRA_*: NO_CRIT, NO_CRUSHING_BLOWS, NO_PARRY_HASTEN … for a swing at it). */
  flagsExtra: number;
  /**
   * Creature::SelectLevel's armour at each level the template can roll, minLevel first (CR l.1511–1566: urand(minlevel, maxlevel), then
   * ceil(creature_classlevelstats.BaseArmor × ArmorModifier), CreatureBaseStats::GenerateArmor CD l.327–330). A totem keeps it after
   * Totem::InitStats sets the owner's level (Totem.cpp l.75: SetLevel only). 21 Dec 2026, a creature's swing at a totem.
   */
  armorByLevel: number[];
  /**
   * A guardian's (character/guardianKinds.ts; 17 Dec 2026) rows for Guardian::InitStatsForLevel (PET l.1069–1470): creature_template's rank,
   * exp, dmgschool and family; pet_levelstats of its own entry at LEVEL (l.1146–1177; null without a row), else its class's
   * creature_classlevelstats at LEVEL (l.1178–1197: BaseHealth[exp], BaseMana); creature_template_addon's auras (Creature::LoadCreaturesAddon).
   */
  guardian?: { rank: number; exp: number; school: number; family: number; variance: number; addonAuras: number[];
    levelStats: { health: number; mana: number; armor: number; stats: number[] } | null; classStats: { health: number; mana: number };
    /**
     * Creature::SelectLevel's weapon (Creature.cpp l.1511–1566) of an entry whose InitStatsForLevel sets none (guardianKinds.ts `selectLevel`):
     * its template's level (min = max; urand between them is not built) and that level's creature_classlevelstats BaseDamage[exp]
     * (GenerateBaseDamage, CreatureData.h l.332–335: damage_base, damage_exp1, damage_exp2).
     */
    selectLevel?: { level: number; baseDamage: number } };
}
const summonPropertiesOut: Record<number, { category: number; faction: number; type: number; slot: number; flags: number }> = {};
const summonCreatures: Record<number, SummonCreatureOut> = {};
{
  const spellRows = dbc("Spell.dbc"), properties = dbc("SummonProperties.dbc");
  const entries = new Set<number>();
  // The summons a cast spell makes itself or through its triggers (17 Dec 2026, the guardians: Mirror Image 55342's 58832 triggers the three
  // image summons, Army of the Dead 42650's PERIODIC_TRIGGER_SPELL 23 casts 42651): TRIGGER_SPELL 64 and TRIGGER_MISSILE 32 effects and
  // PERIODIC_TRIGGER_SPELL auras, followed here because the trigger closure below runs after this block; each spell found is a cast spell.
  const summonSpells = new Set<number>();
  {
    const queue = [...castIds];
    while (queue.length) {
      const id = queue.shift()!;
      if (summonSpells.has(id)) continue;
      summonSpells.add(id);
      const row = spellRows.row(id);
      if (row === undefined) continue;
      for (let e = 0; e < 3; e++) {
        const effect = spellRows.u32(row, 71 + e), aura = spellRows.u32(row, 95 + e), trigger = spellRows.u32(row, 116 + e);
        if (trigger && (effect === 64 || effect === 32 || (effect === 6 && aura === 23)) && spellRows.row(trigger) !== undefined) queue.push(trigger);
      }
    }
  }
  // SIC l.1104–1109 makes 70908's SUMMON a SPELL_EFFECT_SUMMON_PET 56 (the glyphed Water Elemental, "treat it as pet"; CORRECTIONS below):
  // Spell::EffectSummonPet's Pet (PET_KINDS waterElemental, the pets above), no creature summon of EffectSummonType.
  const summonPetByCorrection: ReadonlySet<number> = new Set([70908]);
  for (const id of summonSpells) {
    const row = spellRows.row(id);
    if (row === undefined || summonPetByCorrection.has(id)) continue;
    for (let e = 0; e < 3; e++) {
      if (spellRows.u32(row, 71 + e) !== 28) continue;
      castIds.add(id);
      const propertiesId = spellRows.u32(row, 113 + e), p = properties.row(propertiesId);
      if (p === undefined) throw new Error(`spell ${id} effect ${e}: SummonProperties ${propertiesId} is not in SummonProperties.dbc`);
      summonPropertiesOut[propertiesId] = { category: properties.u32(p, 1), faction: properties.u32(p, 2), type: properties.u32(p, 3), slot: properties.u32(p, 4), flags: properties.u32(p, 5) };
      entries.add(spellRows.u32(row, 110 + e));
    }
  }
  if (entries.size) {
    const list = [...entries].join(",");
    const spellsOf = new Map<number, number[]>();
    for (const [creature, index, spell] of query(`SELECT CreatureID, \`Index\`, Spell FROM creature_template_spell WHERE CreatureID IN (${list}) ORDER BY CreatureID, \`Index\``).map((r) => r.map(Number) as [number, number, number])) {
      const got = spellsOf.get(creature) ?? [];
      if (got.length !== index) throw new Error(`summon ${creature}: creature_template_spell index ${index} after ${got.length} spells (m_spells by index) is not built`);
      got.push(spell);
      spellsOf.set(creature, got);
    }
    for (const r of query(`SELECT t.entry, t.name, i.CombatReach, t.minlevel, t.maxlevel, t.faction, t.unit_class, t.type, t.BaseAttackTime, t.RangeAttackTime, t.DamageModifier, t.HealthModifier, t.ManaModifier, t.ArmorModifier, t.speed_run, t.AIName, t.ScriptName, t.detection_range, m.DisplayScale, i.BoundingRadius, t.flags_extra FROM creature_template t JOIN creature_template_model m ON m.CreatureID = t.entry AND m.Idx = 0 JOIN creature_model_info i ON i.DisplayID = m.CreatureDisplayID WHERE t.entry IN (${list})`)) {
      const n = (i: number) => Number(r[i]);
      const entry = n(0);
      summonCreatures[entry] = { name: r[1]!, spells: spellsOf.get(entry) ?? [], combatReach: Math.fround((n(2) > 0 ? n(2) : 0.388999998569489) * n(18)), boundingRadius: Math.fround(n(19)), scale: n(18), minLevel: n(3), maxLevel: n(4), faction: n(5), unitClass: n(6), type: n(7),
        baseAttackTime: n(8), rangeAttackTime: n(9), damageModifier: n(10), healthModifier: n(11), manaModifier: n(12), armorModifier: n(13), speedRun: n(14), aiName: r[15] ?? "", scriptName: r[16] ?? "", detectionRange: n(17),
        flagsExtra: n(20), armorByLevel: [] };
      for (const id of summonCreatures[entry]!.spells) { castIds.add(id); spellIds.add(id); }
    }
    for (const entry of entries) if (!summonCreatures[entry]) throw new Error(`summon ${entry}: summoned by a kit spell, not in creature_template with a model`);
    // Each rollable level's armour (SummonCreatureOut.armorByLevel).
    const armorRows = new Map(query("SELECT level, class, BaseArmor FROM creature_classlevelstats").map((r) => [`${r[0]}/${r[1]}`, Number(r[2])]));
    for (const c of Object.values(summonCreatures)) {
      const lo = Math.min(c.minLevel, c.maxLevel), hi = Math.max(c.minLevel, c.maxLevel);
      for (let level = lo; level <= hi; level++) {
        const base = armorRows.get(`${level}/${c.unitClass}`);
        if (base === undefined) throw new Error(`summon ${c.name}: no creature_classlevelstats row for level ${level}, class ${c.unitClass}`);
        c.armorByLevel.push(Math.ceil(Math.fround(base * Math.fround(c.armorModifier))));
      }
    }
    // The guardians' rows (character/guardianKinds.ts): an entry with a guardian kind; its InitStatsForLevel auras and addon auras are its
    // sheet's passives (records), its spells cast spells (above).
    for (const entry of entries) {
      const kind = GUARDIAN_KINDS[entry];
      if (!kind) continue;
      const [t] = query(`SELECT \`rank\`, exp, dmgschool, family, unit_class, BaseVariance FROM creature_template WHERE entry=${entry}`);
      if (!t) throw new Error(`guardian ${entry}: no creature_template`);
      const [rank, exp, school, family, unitClass, variance] = t.map(Number) as [number, number, number, number, number, number];
      const [ls] = query(`SELECT hp, mana, armor, str, agi, sta, inte, spi FROM pet_levelstats WHERE creature_entry=${entry} AND level=${LEVEL}`);
      const levelStats = ls ? { health: Number(ls[0]), mana: Number(ls[1]), armor: Number(ls[2]), stats: ls.slice(3, 8).map(Number) } : null;
      const [cs] = query(`SELECT basehp0, basehp1, basehp2, basemana FROM creature_classlevelstats WHERE class=${unitClass} AND level=${LEVEL}`);
      if (!cs) throw new Error(`guardian ${entry}: no creature_classlevelstats of class ${unitClass} at ${LEVEL}`);
      if (exp < 0 || exp > 2) throw new Error(`guardian ${entry}: expansion ${exp}`);
      const [addon] = query(`SELECT auras FROM creature_template_addon WHERE entry=${entry}`);
      const addonAuras = (addon?.[0] ?? "").split(/\s+/).filter(Boolean).map(Number);
      summonCreatures[entry]!.guardian = { rank, exp, school, family, variance, addonAuras, levelStats, classStats: { health: Number(cs[exp]), mana: Number(cs[3]) } };
      if (kind.damage === "selectLevel") {
        const c = summonCreatures[entry]!;
        if (c.minLevel !== c.maxLevel) throw new Error(`guardian ${entry}: SelectLevel's urand(${c.minLevel}, ${c.maxLevel}) (Creature.cpp l.1520) is not built`);
        const [d] = query(`SELECT damage_base, damage_exp1, damage_exp2 FROM creature_classlevelstats WHERE class=${unitClass} AND level=${c.minLevel}`);
        if (!d) throw new Error(`guardian ${entry}: no creature_classlevelstats of class ${unitClass} at ${c.minLevel}`);
        summonCreatures[entry]!.guardian!.selectLevel = { level: c.minLevel, baseDamage: Number(d[exp]) };
      }
      for (const id of [...kind.auras, ...addonAuras, ...(kind.orcCast ? [kind.orcCast] : [])]) spellIds.add(id);
      // A non-passive one (SPELL_ATTR0_PASSIVE 0x40 clear) is an aura the guardian holds (AddAura: the runner's applyAura, guardians.ts), a
      // cast spell's record.
      // A serverside aura (the Ebon Gargoyle's Summon Heal 36492, PetDefines.h l.202) has its Attributes in spell_dbc.
      const attributesOf = (id: number): number => {
        const row = spellRows.row(id);
        if (row !== undefined) return spellRows.u32(row, 4);
        const [a] = query(`SELECT Attributes FROM spell_dbc WHERE ID=${id}`);
        if (!a) throw new Error(`guardian ${entry} aura ${id}: neither Spell.dbc nor spell_dbc has it`);
        return Number(a[0]);
      };
      for (const id of [...kind.auras, ...addonAuras, ...(kind.orcCast ? [kind.orcCast] : [])]) if ((attributesOf(id) & 0x40) === 0) castIds.add(id);
    }
  }
}
// The items a runner carries (spells/items.ts): the kits' reagents (Spell.dbc 52–59 Reagent, 60–67 ReagentCount; Spell::CheckItems S
// l.7605–7645), the items their CREATE_ITEM effects make (107–109 EffectItemType; SE l.1869–1876), the scripts' items (casts.ts
// SCRIPT_ITEMS) and a spec's starting items (specs.ts SpecDef.carry). From item_template: maxcount and stackable (CanStoreNewItem,
// GetMaxStackSize), ItemLimitCategory (ItemLimitCategory.dbc 18 Quantity), and the on-use spell (spelltrigger ITEM_SPELLTRIGGER_ON_USE 0)
// with its charges and the item's cooldowns (Player::AddSpellAndCategoryCooldowns P l.11111–11145); each use spell is a cast spell.
const carried: Record<number, { potion?: true; maxCount: number; stackable: number; limitCategory?: number; limitCount?: number;
  use?: { spell: number; charges: number; cooldown: number; category: number; categoryCooldown: number } }> = {};
{
  const spellRows = dbc("Spell.dbc");
  const entries = new Set<number>([...Object.values(SCRIPT_ITEMS).flat(), ...Object.keys(RAID_CARRY).map(Number), ...Object.values(POTION_ITEM), ...Object.values(SPECS).flatMap((def) => Object.keys(def.carry ?? {}).map(Number))]);
  const scan = (ids: Iterable<number>): void => {
    for (const id of ids) {
      const row = spellRows.row(id);
      if (row === undefined) continue;
      for (let r = 0; r < 8; r++) if ((spellRows.u32(row, 52 + r) | 0) > 0) entries.add(spellRows.u32(row, 52 + r));
      for (let e = 0; e < 3; e++) if (spellRows.u32(row, 71 + e) === 24 && spellRows.u32(row, 107 + e)) entries.add(spellRows.u32(row, 107 + e));
    }
  };
  scan(castIds);
  if (entries.size) {
    const limits = dbc("ItemLimitCategory.dbc");
    const cols = ["entry", "class", "subclass", "maxcount", "stackable", "ItemLimitCategory", ...[1, 2, 3, 4, 5].flatMap((i) => [`spellid_${i}`, `spelltrigger_${i}`, `spellcharges_${i}`, `spellcooldown_${i}`, `spellcategory_${i}`, `spellcategorycooldown_${i}`])];
    for (const r of query(`SELECT ${cols.join(",")} FROM item_template WHERE entry IN (${[...entries].join(",")})`)) {
      const v = (name: string): number => Number(r[cols.indexOf(name)]);
      const entry = v("entry"), limitCategory = v("ItemLimitCategory");
      const item: (typeof carried)[number] = { ...(v("class") === 0 && v("subclass") === 1 ? { potion: true as const } : {}), maxCount: v("maxcount"), stackable: v("stackable") };
      if (limitCategory) {
        const row = limits.row(limitCategory);
        if (row === undefined) throw new Error(`item ${entry}: ItemLimitCategory ${limitCategory} not in ItemLimitCategory.dbc`);
        item.limitCategory = limitCategory;
        item.limitCount = limits.u32(row, 18);
      }
      const uses = [1, 2, 3, 4, 5].filter((i) => v(`spellid_${i}`) > 0);
      if (uses.length > 1) throw new Error(`item ${entry}: more than one item spell is not built`);
      for (const i of uses) {
        if (v(`spelltrigger_${i}`) !== 0) throw new Error(`item ${entry}: item spell trigger ${v(`spelltrigger_${i}`)} is not built (only ON_USE 0)`);
        item.use = { spell: v(`spellid_${i}`), charges: v(`spellcharges_${i}`), cooldown: v(`spellcooldown_${i}`), category: v(`spellcategory_${i}`), categoryCooldown: v(`spellcategorycooldown_${i}`) };
        castIds.add(item.use.spell);
      }
      carried[entry] = item;
    }
    for (const entry of entries) if (!carried[entry]) throw new Error(`item ${entry}: a kit's reagent or created item, not in item_template`);
  }
}
// S8a2 Task 14: the objects the kits summon (SPELL_EFFECT_SUMMON_OBJECT_SLOT1–4, 104–107; Spell::EffectSummonObject SE l.4787–4848): the
// hunter's traps. gameobject_template's GAMEOBJECT_TYPE_TRAP fields (GameObjectData.h l.113–131): diameter (Data2), spellId (Data3), type
// (Data4: 0 stays, 1 despawns after its cast, 2 a bomb), cooldown (Data5, seconds), startDelay (Data7, seconds). The trap's spell is cast
// (GameObject::Update GO l.893–898), so it gets cast fields. GAMEOBJECT_TYPE_GENERIC 5 (the warlock's Demonic Circle 191083) is a marker
// with no behaviour of its own: its type only (its script reads its place, spell_warlock.cpp l.903–954). Any other object type is an error.
const gameObjects: Record<number, { type: number; diameter: number; spell: number; trapType: number; cooldown: number; startDelay: number }> = {};
{
  const summonDbc = dbc("Spell.dbc");
  const entries = new Set<number>();
  for (const id of castIds) {
    const row = summonDbc.row(id);
    if (row === undefined) continue;
    for (let e = 0; e < 3; e++) { const effect = summonDbc.u32(row, 71 + e); if (effect >= 104 && effect <= 107) entries.add(summonDbc.u32(row, 110 + e)); }
  }
  if (entries.size) {
    for (const r of query(`SELECT entry, type, Data2, Data3, Data4, Data5, Data7 FROM gameobject_template WHERE entry IN (${[...entries].join(",")})`)) {
      const [entry, type, diameter, spell, trapType, cooldown, startDelay] = r.map(Number) as [number, number, number, number, number, number, number];
      if (type === 5) { gameObjects[entry] = { type, diameter: 0, spell: 0, trapType: 0, cooldown: 0, startDelay: 0 }; continue; }
      if (type !== 6) throw new Error(`gameobject ${entry}: a summoned object of type ${type} is not built (only GAMEOBJECT_TYPE_TRAP 6 and GENERIC 5)`);
      gameObjects[entry] = { type, diameter, spell, trapType, cooldown, startDelay };
      if (spell) castIds.add(spell);
    }
    for (const entry of entries) if (!gameObjects[entry]) throw new Error(`gameobject ${entry}: summoned by a kit spell, not in gameobject_template`);
  }
}
// A weapon enchant's combat spell (ITEM_ENCHANTMENT_TYPE_COMBAT_SPELL 1), cast by Player::CastItemCombatSpell (P l.7521–7604; S12a2 Task 5).
for (const e of Object.values(enchantments)) for (const x of e.effects) if (x.type === 1 && x.arg) castIds.add(x.arg);
for (const id of castIds) spellIds.add(id);
for (const s of Object.values(specs)) for (const id of [...s.talents, ...s.glyphs]) spellIds.add(id);
for (const set of Object.values(itemSets)) for (const [, spell] of set.bonuses) spellIds.add(spell);
for (const item of Object.values(items)) for (const spell of item.equip) spellIds.add(spell);
// An enchant's equip spell (ITEM_ENCHANTMENT_TYPE_EQUIP_SPELL 3).
for (const e of Object.values(enchantments)) for (const x of e.effects) if (x.type === 3 && x.arg) spellIds.add(x.arg);
// The spells a script reads but does not cast (casts.ts SCRIPT_READS): their effects only.
for (const id of Object.values(SCRIPT_READS).flat()) spellIds.add(id);
interface SpellOut {
  name: string; rank: string;
  /** Attributes (SPELL_ATTR0), the shapeshift masks it needs and forbids, the equipped item it needs (class -1: none). */
  attributes: number; stances: number; stancesNot: number; itemClass: number; itemSubclassMask: number; itemInventoryMask: number;
  icon: number; family: number; familyFlags: [number, number, number]; school: number;
  /** AttributesEx1–7 (also on passive spells, which the proc system reads), the DBC's proc defaults (SM
   * l.2119–2126), and a talent spell's rank (Talent.dbc). */
  attributesEx: number[]; procFlags: number; procChance: number; procCharges: number; talentRank?: number;
  /** Dispel (field 2: DISPEL_DISEASE 3, which GetDiseasesByCaster reads, U l.5921–5975). */
  dispel: number;
  /** AuraInterruptFlags (field 32), when not 0: LoadSpellSpecific's food and drink test reads AURA_INTERRUPT_FLAG_NOT_SEATED (SI l.2087). */
  auraInterruptFlags?: number;
  /** Mechanic (field 3), when not 0: Creature::IsImmunedToSpell reads it (CR l.2319–2320). */
  mechanic?: number;
  /** The effects without an Effect that hold base points (SpellEffectInfo SI l.326–352; CalcValue reads them, SI l.409–448). */
  valueOnly?: { i: number; points: number; dieSides: number; perLevel: number }[];
  /** `i`: the effect's index (0–2), which spell modifiers name (SPELLMOD_EFFECT1/2/3). `points` is the
   * smallest value (BasePoints + 1 when DieSides > 0); a roll adds 0 … dieSides − 1 (SpellEffectInfo::CalcValue). */
  effects: { i: number; effect: number; aura: number; points: number; dieSides: number; perLevel: number; bonusMultiplier: number; target: number; targetB: number; radius: number; misc: number; miscB: number; trigger: number; amplitude: number; classMask: [number, number, number];
    /** EffectChainTarget (fields 104–106) and EffectDamageMultiplier (fields 216–218, DBC l.1773). */
    chain: number; damageMultiplier: number; valueMultiplier?: number; perCombo?: number;
    /** EffectMechanic (fields 83–85), when not 0: Creature::IsImmunedToSpellEffect reads it (CR l.2341–2345). */
    mechanic?: number;
    /** EffectItemType (fields 107–109), when not 0: the item a CREATE_ITEM effect makes (SE l.1869–1876). */
    item?: number }[];
  /** A cast spell's cast fields (a kit's, a script's or a triggered spell); absent for passive spells. */
  cast?: { castTime: number; recovery: number; categoryRecovery: number; category: number; gcdCategory: number; gcd: number; duration: number; maxDuration: number;
    powerType: number; manaCost: number; manaCostPct: number; range: number;
    /** SpellRange.dbc's friendly maximum (field 4): GetSpellMaxRangeForTarget at a friendly target (O l.3974–3986). */
    rangeFriendly: number;
    speed: number; dmgClass: number; attributesEx: number[]; baseLevel: number; spellLevel: number; maxLevel: number; stackAmount: number;
    interruptFlags: number; channelInterruptFlags: number; maxTargets: number; rangeIndex: number; targets: number;
    /** PreventionType (field 214; EffectInterruptCast SE l.3955 reads the interrupted cast's). */
    preventionType: number;
    runeCost?: [number, number, number, number]; rangeFlags: number; facing: number;
    /** CasterAuraSpell (field 24; Spell::CheckCast S l.6003–6004). */
    casterAuraSpell: number;
    /**
     * ExcludeCasterAuraSpell and ExcludeTargetAuraSpell (fields 26 and 27; Spell::CheckCast S l.6005–6006, SpellInfo::CheckTarget
     * SI l.1860–1861, Spell::PrepareTriggersExecutedOnHit S l.9172–9180; S7a1 Task 3): Power Word: Shield's Weakened Soul 6788.
     */
    excludeCasterAuraSpell: number; excludeTargetAuraSpell: number;
    /** CasterAuraState, TargetAuraState, CasterAuraStateNot, TargetAuraStateNot (fields 20–23; CheckCast S l.5997–6001, CheckTarget). */
    auraStates: [number, number, number, number];
    /** SpellVisual (fields 131–132): Spell::IsNeedSendToClient (S l.8469–8476) sends no SMSG_SPELL_GO of a triggered spell without one. */
    visual: [number, number];
    /**
     * TargetCreatureType (field 17) and SpellRange.dbc's minimum hostile and friendly range (fields 1–2), omitted when 0: the client's
     * target and range tests read them (Wow.exe 0x809610, 0x80bc80, 0x7ff480); the engine's adapter (clientTargets.ts) refuses them
     * (S3c2 Task 2).
     */
    targetCreatureType?: number; minRange?: number; minRangeFriendly?: number;
    /** ActiveIconID (field 134), where not 0: the client's press reads it (Wow.exe 0x802cb0; clientInput.ts). */
    activeIcon?: number;
    /**
     * EffectImplicitTargetA 1–3 as Spell.dbc has them (fields 86–88): before AzerothCore's corrections, and for effects without an
     * Effect too (Heart Strike's third, 25), as the client's tests read them (0x80c790 the first, 0x809610 all three; S3c2 Task 2).
     */
    implicitTargetsA: [number, number, number];
    /** Reagent and ReagentCount (fields 52–59, 60–67), the pairs with an item: Spell::CheckItems S l.7605–7645, TakeReagents S l.5737–5783. */
    reagents?: [number, number][] };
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
// For CheckCast (S1b Task 8): 16 Targets (TARGET_FLAG_*, SpellInfo.h l.45–72), 46 rangeIndex itself (RangeEntry 1 is
// exempt from CheckRange, S l.7360–7361; no SpellInfoCorrections RangeEntry fix touches an exported spell).
// For the procs (S1b; DBCStructure.h l.1708–1769): 31 InterruptFlags, 33 ChannelInterruptFlags, 34–36 procFlags,
// procChance, procCharges, 89–91 EffectImplicitTargetB, 92–94 EffectRadiusIndex (SpellRadius.dbc 1 min, 2 per
// level, 3 max: yards), 212 MaxAffectedTargets.
// For S2a1 (melee, runes): 19 FacingCasterFlags, 226 RuneCostID (SpellRuneCost.dbc, DBC l.1840–1848: 1–3 the rune
// costs, 4 the runic power gain; AzerothCore reads 1–3 by RuneType blood 0, unholy 1, frost 2, S l.5638–5641, which
// the data confirms: Plague Strike 49921 [0,1,0], Icy Touch 49909 [0,0,1]; DBC l.1843's comment says frost before
// unholy), SpellRange.dbc 5 Flags (SPELL_RANGE_MELEE 1, SPELL_RANGE_RANGED 2, Spell.h l.101–102).
// For S2a3 (Mind Freeze): 214 PreventionType (DBC l.1771, between DmgClass 213 and StanceBarOrder 215).
const spellDbc = dbc("Spell.dbc");
// A talent with SPELL_EFFECT_LEARN_SPELL 36 teaches its TriggerSpell (Player::_addTalentAurasAndSpells P l.3126–3134):
// Will of the Necropolis 50150 teaches its absorb 52286. The sheet adds a taught passive spell (sheet.ts).
for (const s of Object.values(specs)) for (const id of s.talents) {
  const row = spellDbc.row(id);
  if (row === undefined) continue;
  for (let e = 0; e < 3; e++) if (spellDbc.u32(row, 71 + e) === 36 && spellDbc.u32(row, 116 + e)) spellIds.add(spellDbc.u32(row, 116 + e));
}

// ---- the class spells a premade knows (stage S5a1 Task 3) ----
// mod-playerbots teaches a bot every class trainer's spell (PB Bot/Factory/PlayerbotFactory.cpp l.3549–3597 InitAvailableSpells: the
// trainers of TRAINER_TYPE_CLASS whose Requirement is the class, Trainer::IsTrainerValidForPlayer TR l.223–233) that
// Trainer::CanTeachSpell allows (TR l.140–159), in the trainer's row order. The class's main trainer is listed once per trainer creature
// (trainerIdCache, PB l.3551–3571: 15 to 36 creatures), and InitAvailableSpells runs before and after the talents (PB l.900, l.923), so its
// rows pass many times: the fixed point below. GetDefaultSpellState (TR l.168–221):
// - known (HasSpell) is skipped;
// - IsSpellFitByClassAndRace (Player.cpp l.12660–12687, with SkillLineAbility.dbc and SkillRaceClassInfo.dbc, DBCStores.cpp l.440–445,
//   l.912–931) for every Alliance race the class may have (Looks.ts CLASS_RACES); a row that fits some of them but not all is an error,
//   since `known` is the spec's, not a member's;
// - ReqSkillLine: riding only (762), from the conf's mount levels (InitSkills PB l.3384–3391 learns 33388, 33391, 34090, 34091: 75, 150, 225,
//   300; seeded, since trainer rows need them: Flight Form);
// - ReqAbility1–3 known; ReqLevel ≤ 80;
// - the ranks: a spell with SPELL_EFFECT_LEARN_SPELL 36 is known once all its learned spells are, and each learned spell's previous rank
//   must be known; any other spell's previous rank must be known (GetPrevSpellInChain);
// - spell_required's spells (GetSpellsRequiredForSpellBounds) known.
// A spell with LEARN_SPELL is cast and teaches its triggers (TR l.28–31, PB l.3591–3594); any other is learnt, with its own LEARN_SPELL
// triggers. The seeds: the premade's talents and glyphs, the talents' LEARN_SPELL triggers (P l.3126–3134) and InitClassSpells' spells
// (PB l.3599–3694, at level 80). [I] The spells a new character learns with its skills (Player::learnSkillRewardedSpells, Player.cpp
// l.12281–) are not seeded. Each chain keeps its highest known rank.
const clientFiles = new ClientFiles(config.clientDirectory);
/** Each premade's known spells with every learned rank (the block below), for the charm table. */
const knownAll = new Map<string, number[]>();
const clientDbc = async (file: string): Promise<Dbc> => {
  const bytes = await clientFiles.read("enGB", `DBFilesClient\\${file}`);
  if (!bytes) throw new Error(`the client has no ${file}`);
  return new Dbc(bytes, file);
};
{
  const skillLineAbility = await clientDbc("SkillLineAbility.dbc"), skillRaceClass = await clientDbc("SkillRaceClassInfo.dbc"), skillLine = dbc("SkillLine.dbc");
  /** SkillLineAbility.dbc by spell: [SkillLine, RaceMask, ClassMask] (fields 1, 3, 4; DBCStructure.h l.1633–1648). */
  const abilitiesOf = new Map<number, [number, number, number][]>();
  for (let r = 0; r < skillLineAbility.recordCount; r++) {
    const spell = skillLineAbility.u32(r, 2), l = abilitiesOf.get(spell) ?? [];
    l.push([skillLineAbility.u32(r, 1), skillLineAbility.u32(r, 3), skillLineAbility.u32(r, 4)]);
    abilitiesOf.set(spell, l);
  }
  /** SkillRaceClassInfo.dbc by skill: [RaceMask, ClassMask] (fields 1–3), of skills SkillLine.dbc has (DBCStores.cpp l.440–445). */
  const raceClassOf = new Map<number, [number, number][]>();
  for (let r = 0; r < skillRaceClass.recordCount; r++) {
    const skill = skillRaceClass.u32(r, 1);
    if (skillLine.row(skill) === undefined) continue;
    const l = raceClassOf.get(skill) ?? [];
    l.push([skillRaceClass.u32(r, 2), skillRaceClass.u32(r, 3)]);
    raceClassOf.set(skill, l);
  }
  const fits = (spell: number, race: number, classId: number): boolean => {
    const entries = abilitiesOf.get(spell);
    if (!entries) return true;
    return entries.some(([skill, raceMask, classMask]) => (!raceMask || (raceMask & (1 << (race - 1))) !== 0) && (!classMask || (classMask & (1 << (classId - 1))) !== 0)
      && (raceClassOf.get(skill) ?? []).some(([rm, cm]) => (!rm || (rm & (1 << (race - 1))) !== 0) && (!cm || (cm & (1 << (classId - 1))) !== 0)));
  };
  const RIDING = 762;
  const ridingSteps = ([["UseGroundMountAtMinLevel", 33388, 75], ["UseFastGroundMountAtMinLevel", 33391, 150], ["UseFlyMountAtMinLevel", 34090, 225], ["UseFastFlyMountAtMinLevel", 34091, 300]] as const)
    .filter(([key]) => LEVEL >= Number(option(key)));
  const riding = Math.max(0, ...ridingSteps.map(([, , value]) => value)), ridingSpells = ridingSteps.map(([, spell]) => spell);
  /** InitClassSpells (PB l.3599–3694) at level 80, by class id. */
  const INIT_CLASS_SPELLS: Record<number, number[]> = {
    1: [78, 2457, 71, 355, 7386, 2458], 2: [21084, 635, 7328, 5502], 4: [1752, 2098], 6: [45477, 47541, 45462, 45902, 53428, 50977, 49142, 48778],
    3: [2973, 75, 883, 1515, 6991, 982, 2641], 5: [585, 2050], 8: [133, 168], 9: [687, 686, 688, 697, 712, 691], 11: [5176, 5185, 5487, 6795, 6807],
    7: [403, 331, 8071, 3599, 5394],
  };
  const learns = (id: number): number[] => { const row = spellDbc.row(id); return row === undefined ? [] : [0, 1, 2].filter((e) => spellDbc.u32(row, 71 + e) === 36 && spellDbc.u32(row, 116 + e)).map((e) => spellDbc.u32(row, 116 + e)); };
  const prevRank = (id: number): number | undefined => { const chain = chainOfSpell.get(id); const i = chain ? chain.indexOf(id) : -1; return i > 0 ? chain![i - 1] : undefined; };
  const required = new Map<number, number[]>();
  for (const [spell, req] of query("SELECT spell_id, req_spell FROM spell_required")) required.set(Number(spell), [...(required.get(Number(spell)) ?? []), Number(req)]);
  const trainerRows = query("SELECT t.Requirement, s.SpellId, s.ReqLevel, s.ReqAbility1, s.ReqAbility2, s.ReqAbility3, s.ReqSkillLine, s.ReqSkillRank FROM trainer t JOIN trainer_spell s ON s.TrainerId = t.Id WHERE t.Type = 0 ORDER BY t.Id, s.SpellId")
    .map((r) => r.map(Number));
  for (const [key, s] of Object.entries(specs)) {
    const cls = key.split(":")[0]!, classId = CLASS_IDS[cls]!, races = CLASS_RACES[cls];
    if (!races) throw new Error(`${key}: no Alliance races (Looks.ts CLASS_RACES)`);
    const known = new Set<number>([...s.talents, ...s.glyphs, ...(INIT_CLASS_SPELLS[classId] ?? []), ...ridingSpells]);
    const learn = (id: number) => { known.add(id); for (const t of learns(id)) known.add(t); };
    for (const id of [...known]) for (const t of learns(id)) known.add(t);
    for (let grew = true; grew;) {
      grew = false;
      for (const [requirement, spell, level, r1, r2, r3, skill, skillRank] of trainerRows) {
        if (requirement !== classId || known.has(spell!)) continue;
        const fit = races.filter((race) => fits(spell!, race, classId));
        if (!fit.length) continue;
        if (fit.length !== races.length) throw new Error(`${key}: trainer spell ${spell} fits races ${fit.join(", ")} of ${races.join(", ")}: a known spell per race is not built`);
        if (skill) {
          if (skill !== RIDING) throw new Error(`${key}: trainer spell ${spell} needs skill line ${skill} (TR l.178–179): not built`);
          if (riding < skillRank!) continue;
        }
        if ([r1, r2, r3].some((r) => r && !known.has(r))) continue;
        if (level! > LEVEL) continue;
        const taught = learns(spell!);
        if (taught.length) {
          if (taught.every((t) => known.has(t))) continue;
          if (taught.some((t) => { const p = prevRank(t); return p !== undefined && !known.has(p); })) continue;
        } else { const p = prevRank(spell!); if (p !== undefined && !known.has(p)) continue; }
        if ((required.get(spell!) ?? []).some((r) => !known.has(r))) continue;
        if (taught.length) for (const t of taught) learn(t); else learn(spell!);
        grew = true;
      }
    }
    // Charmed runners Task 3: every rank it learned, for the charm table below (Player::PrepareCharmAISpells walks the Active ones).
    knownAll.set(key, [...known]);
    // The bot holds every rank; its casts take the highest (PlayerbotAI::CanCastSpell by name): each chain's highest known rank.
    s.known = [...known].filter((id) => { const chain = chainOfSpell.get(id); return !chain || !chain.slice(chain.indexOf(id) + 1).some((x) => known.has(x)); })
      .filter((id) => !s.talents.includes(id) && !s.glyphs.includes(id)).sort((a, b) => a - b);
  }
}
// ---- the charm spell table (charmed runners Task 3) ----
// Each runner premade's charm table: Player::PrepareCharmAISpells (P l.15893–16004) over its Active spells (P l.3170–3205,
// SpellInfo::ComputeIsStackableWithRanks SI l.1157–1188; charm.ts activeRanks), made at login (PlayerStorage.cpp l.5717). The pick walks
// ascending ids with the lowest id on a tie [I] [Fable, 6 Dec 2026, Q3]; `alternatives` holds every spell the server could put in each slot
// under another map order or urand outcome (the parity capture compares against these). The walk is over m_spells (Player.h l.194), which
// in this AzerothCore holds:
// - the spells learnt (trainer, InitClassSpells, riding: PlayerbotFactory InitAvailableSpells / InitClassSpells; above), every rank;
// - a talent's LEARN_SPELL triggers (_addTalentAurasAndSpells P l.3126–3135; LearnTalent P l.14443–14446);
// - a talent spell itself only when Talent.dbc's addToSpellBook (field 19) is set and the spell is neither passive nor a LEARN_SPELL one
//   (LearnTalent P l.14431–14437: learnSpell); every other talent is in m_talents only (addTalent P l.3009–3050), outside the walk;
// - not the glyphs (their spells are auras, not learnt spells).
// [I] The records are Spell.dbc's, before SpellInfoCorrections and spell_dbc (charm.ts head). A table spell is a cast id: the runner must be
// able to build it (tests/engine-charm-table.test.ts; an export error names a spell it cannot, never dropped [Fable, 6 Dec 2026, Q2]).
const charmSpells: Record<string, { slots: CharmSlots; alternatives: Record<CharmSlot, number[]> }> = {};
// Every premade's row is exported (charm.ts CHARM_PREMADES, 17 Dec 2026); none is printed only.
const CHARM_INFO_PREMADES: string[] = [];
{
  const castTimeDbc = dbc("SpellCastTimes.dbc");
  const records = new Map<number, CharmRecord>();
  const charmRecord = (id: number): CharmRecord => {
    const cached = records.get(id);
    if (cached) return cached;
    const row = spellDbc.row(id);
    if (row === undefined) throw new Error(`charm table: spell ${id} is not in Spell.dbc (a spell_dbc record in m_spells is not built)`);
    const u = (f: number) => spellDbc.u32(row, f), i32 = (f: number) => u(f) | 0;
    const ct = castTimeDbc.row(u(28));
    const r: CharmRecord = {
      id, family: u(208), attributes: u(4), attributesEx: [5, 6, 7, 8, 9, 10, 11].map(u), stances: u(12),
      castTime: charmCastTime(ct === undefined ? 0 : castTimeDbc.i32(ct, 1), u(4), u(7)),
      maxLevel: u(37), baseLevel: u(38), spellLevel: u(39), powerType: i32(41),
      effects: [0, 1, 2].map((e) => ({ i: e, effect: u(71 + e), aura: u(95 + e), basePoints: i32(80 + e), dieSides: i32(74 + e), perLevel: spellDbc.f32(row, 77 + e) })),
    };
    records.set(id, r);
    return r;
  };
  const lookup: CharmLookup & { chainOf(id: number): readonly number[] | undefined } = {
    record: charmRecord,
    chainOf: (id) => chainOfSpell.get(id),
    nextRank: (id) => { const chain = chainOfSpell.get(id); const i = chain ? chain.indexOf(id) : -1; return i >= 0 && i + 1 < chain!.length ? chain![i + 1] : undefined; },
    isHighRankOf: (a, b) => { const chain = chainOfSpell.get(a); return !!chain && chain === chainOfSpell.get(b) && chain.indexOf(a) > chain.indexOf(b); },
  };
  // Talent.dbc: each rank's spell → addToSpellBook (field 19; DBCfmt TalentEntryfmt).
  const toSpellBook = new Map<number, boolean>();
  for (let row = 0; row < talents.recordCount; row++) for (let f = 4; f <= 8; f++) { const spell = talents.u32(row, f); if (spell) toSpellBook.set(spell, talents.u32(row, 19) !== 0); }
  const learnsSpell = (id: number): boolean => charmRecord(id).effects.some((e) => e.effect === 36);
  for (const key of [...CHARM_PREMADES, ...CHARM_INFO_PREMADES]) {
    const s = specs[key], all = knownAll.get(key);
    if (!s || !all) throw new Error(`charm table: no premade ${key}`);
    const inSpellBook = (id: number): boolean => toSpellBook.get(id) === true && !(charmRecord(id).attributes & 0x40) && !learnsSpell(id);
    const mSpells = all.filter((id) => !s.glyphs.includes(id) && (!s.talents.includes(id) || inSpellBook(id)));
    const spells = activeRanks(mSpells, lookup);
    const slots = prepareCharmAISpells(spells, lookup, { level: LEVEL, coin: () => 0, roll: (min) => min });
    const alternatives = charmAlternatives(spells, lookup, LEVEL);
    console.log(`charm table ${key}: ${JSON.stringify(slots)}`);
    console.log(`charm alternatives ${key}: ${JSON.stringify(alternatives)}`);
    if (!CHARM_PREMADES.includes(key)) continue;
    charmSpells[key] = { slots, alternatives };
    for (const id of Object.values(slots)) if (id) { castIds.add(id); spellIds.add(id); }
  }
}
// The closure of triggered spells: an aura effect (SpellEffectInfo::IsAura, SI l.363–366, 378–407) of
// PROC_TRIGGER_SPELL 42 or DUMMY 4 (both AuraEffect::HandleProcTriggerSpellAuraProc, SAE l.1323–1325, l.6935–6950; the Retribution T10 2P
// 70765's 70769, 11 Dec 2026), ADD_TARGET_TRIGGER 109 (Spell::PrepareTriggersExecutedOnHit S l.9214–9238, cast at each hit target by
// DoTriggersOnSpellHit l.3378–3407; Shadow Weaving's 15258, Blood Frenzy's 30070, Frostbite's 12494, Predatory Strikes' 69369, 18 Dec 2026),
// PERIODIC_TRIGGER_SPELL 23
// (SAE l.6032), their _WITH_VALUE forms 231 (SAE l.6952) and 227 (SAE l.6273), or the effects TRIGGER_SPELL 64
// (Spell::EffectTriggerSpell, SpellEffects.cpp l.808), TRIGGER_MISSILE 32 (l.984), TRIGGER_SPELL_WITH_VALUE 142 and TRIGGER_MISSILE_SPELL_WITH_VALUE 148 (l.220)
// names a spell the runner casts. A trigger id Spell.dbc does not have is nothing in AzerothCore too
// (SAE l.6946–6949), unless the server's spell_dbc has it (Blood Presence 63611 triggers 1206 "Dummy Proc"): its
// record and cast fields come from the spell_dbc fallback below (Rune Strike's 56817 from 56816). The
// spell_dbc spells' own triggers are followed too (72958 triggers 72957).
const TRIGGER_AURA_EFFECTS = new Set([6, 27, 35, 65, 119, 128, 129, 143]);
/** A spell's effects as [Effect, ApplyAuraName, TriggerSpell]: Spell.dbc's, else the server's spell_dbc, else none. */
const triggerFields = (id: number): [number, number, number][] | undefined => {
  const row = spellDbc.row(id);
  if (row !== undefined) return [0, 1, 2].map((e) => [spellDbc.u32(row, 71 + e), spellDbc.u32(row, 95 + e), spellDbc.u32(row, 116 + e)]);
  const r = query(`SELECT ${[1, 2, 3].map((i) => `Effect_${i}, EffectAura_${i}, EffectTriggerSpell_${i}`).join(", ")} FROM spell_dbc WHERE ID = ${id}`)[0];
  return r && [0, 1, 2].map((e) => [Number(r[3 * e]), Number(r[3 * e + 1]), Number(r[3 * e + 2])]);
};
/** ExcludeCasterAuraSpell and ExcludeTargetAuraSpell (Spell.dbc fields 26 and 27, else spell_dbc's columns of the same names). */
const excludeFields = (id: number): [number, number] => {
  const row = spellDbc.row(id);
  if (row !== undefined) return [spellDbc.u32(row, 26), spellDbc.u32(row, 27)];
  const r = query(`SELECT ExcludeCasterAuraSpell, ExcludeTargetAuraSpell FROM spell_dbc WHERE ID = ${id}`)[0];
  return r ? [Number(r[0]), Number(r[1])] : [0, 0];
};
// The auras a proc condition names (CONDITION_SOURCE_TYPE_SPELL_PROC 24, CONDITION_AURA 1's ConditionValue1, S3a2 Task 17: Revitalize's
// Mutated Abomination 70405): their records, so that procs.ts conditionsMet reads their effects (HasAuraEffect, U l.5745–5758), with what they trigger.
for (const [entry, type, v1] of query("SELECT SourceEntry, ConditionTypeOrReference, ConditionValue1 FROM conditions WHERE SourceTypeOrReferenceId = 24"))
  if (type === "1" && spellIds.has(Number(entry))) spellIds.add(Number(v1));
// spell_linked_spell's aura links (type 2, SPELL_LINK_AURA SpellMgr.h l.101; SpellMgr::LoadSpellLinked SM l.2625–2665): an applied aura
// adds each positive effect's aura by its caster and takes it with it on removal; a negative one is an immunity to that spell id
// (Aura::HandleAuraSpecificMods SA l.1364–1402). Only a positive trigger is ever asked for (GetSpellLinked(GetId() + SPELL_LINK_AURA)).
// A row whose spell neither Spell.dbc nor spell_dbc has is skipped, as the loader skips it (SM l.2649–2660). Righteous Fury 25780 and
// Frost Presence 48263 link "Tank Class Passive Threat" 57340. The linked auras join the closure below with their cast fields
// (Unit::AddAura reads the duration and the stacks).
const auraLinkRows = new Map<number, number[]>();
for (const [trigger, effect] of query("SELECT spell_trigger, spell_effect FROM spell_linked_spell WHERE type = 2").map((r) => r.map(Number) as [number, number])) {
  if (trigger <= 0 || !triggerFields(trigger) || !triggerFields(Math.abs(effect))) continue;
  (auraLinkRows.get(trigger) ?? auraLinkRows.set(trigger, []).get(trigger)!).push(effect);
}
// spell_linked_spell's type 0 (SPELL_LINK_CAST / SPELL_LINK_REMOVE, SpellMgr.h l.98–102): a positive trigger casts each positive effect
// at the end of Spell::_cast (S l.4204–4215: at the cast's unit target, else the caster, triggered) and removes each negative one's auras
// from the caster; a negative trigger fires when that aura is removed (SA l.1384–1391: a positive effect cast at the holder, unless by
// death; a negative one's auras removed). Ardent Defender's heal 66235 casts its debuff 66233 so. The skips are the loader's (above). The
// cast effects join the closure below. Type 1 (SPELL_LINK_HIT, S l.3413) is not built: an exported cast spell with such a row is an error.
const castLinkRows = new Map<number, number[]>(), removeLinkRows = new Map<number, number[]>(), hitLinkRows = new Map<number, number[]>();
for (const [trigger, effect, type] of query("SELECT spell_trigger, spell_effect, type FROM spell_linked_spell WHERE type IN (0, 1)").map((r) => r.map(Number) as [number, number, number])) {
  if (!triggerFields(Math.abs(trigger)) || !triggerFields(Math.abs(effect))) continue;
  const rows = type === 1 ? hitLinkRows : trigger > 0 ? castLinkRows : removeLinkRows;
  const key = Math.abs(trigger);
  (rows.get(key) ?? rows.set(key, []).get(key)!).push(effect);
}
// spell_pet_auras (SpellMgr::LoadSpellPetAuras SM l.2476–2534; S8a2 Task 10): a spell's DUMMY effect (or DUMMY aura) that, on a player, adds a
// pet aura (Unit::AddPetAura U l.13384–13394): his pet casts `aura` at itself (Unit::CastPetAura l.13408–13420), for the pet entry `pet` (0:
// any). The rows of every exported spell; their auras join the closure below as cast spells.
const petAuraRows = new Map<number, { effect: number; pet: number; aura: number }[]>();
for (const [spell, effect, pet, aura] of query("SELECT spell, effectId, pet, aura FROM spell_pet_auras").map((r) => r.map(Number) as [number, number, number, number]))
  (petAuraRows.get(spell) ?? petAuraRows.set(spell, []).get(spell)!).push({ effect, pet, aura });
const absent = new Set<number>();
{
  const queue = [...spellIds], seen = new Set(queue);
  while (queue.length) {
    const id = queue[0]!;
    for (const link of [...(auraLinkRows.get(id) ?? []), ...(castLinkRows.get(id) ?? []), ...(removeLinkRows.get(id) ?? []), ...(hitLinkRows.get(id) ?? []), ...(petAuraRows.get(id) ?? []).map((r) => r.aura)]) {
      if (link < 0 || castIds.has(link)) continue;
      spellIds.add(link);
      castIds.add(link);
      if (!seen.has(link)) { seen.add(link); queue.push(link); }
    }
    // A cast spell's negative exclude aura becomes its precast (Spell::PrepareTriggersExecutedOnHit S l.9172–9180, S7a1 Task 3): Power
    // Word: Shield's Weakened Soul 6788. Both fields join with their cast fields (procs.ts isPositiveSpell decides, cast.ts preCastSpell).
    if (castIds.has(id)) for (const ex of excludeFields(id)) {
      if (!ex || castIds.has(ex) || !triggerFields(ex)) continue;
      spellIds.add(ex);
      castIds.add(ex);
      if (!seen.has(ex)) { seen.add(ex); queue.push(ex); }
    }
    for (const [effect, aura, trigger] of triggerFields(queue.shift()!) ?? []) {
      // The spells an aura type's proc handler casts by id (AURA_CASTS: aura 225's 41637 and 33110, SAE l.7044–7090; S7a2 Task 2).
      if (TRIGGER_AURA_EFFECTS.has(effect)) for (const cast of AURA_CASTS[aura] ?? []) {
        if (castIds.has(cast)) continue;
        spellIds.add(cast);
        castIds.add(cast);
        if (!seen.has(cast)) { seen.add(cast); queue.push(cast); }
      }
      const triggers = trigger && ((TRIGGER_AURA_EFFECTS.has(effect) && [42, 23, 231, 227, 4, 109].includes(aura)) || [64, 32, 142, 148].includes(effect));
      if (!triggers || castIds.has(trigger)) continue;
      // A trigger neither Spell.dbc nor spell_dbc has: EffectTriggerSpell logs and does nothing (SE l.931–937); the runner skips
      // exactly these (data.ts isAbsentSpell).
      if (!triggerFields(trigger)) { absent.add(trigger); continue; }
      spellIds.add(trigger);
      castIds.add(trigger);
      if (!seen.has(trigger)) { seen.add(trigger); queue.push(trigger); }
    }
  }
}
// The spells AzerothCore's effect handlers cast by id (EFFECT_CASTS): EffectActivateRune's 47804 (SE l.6162). A cast added here
// triggers nothing (47804's effects are DUMMYs), so it comes after the trigger closure.
for (const id of [...castIds]) {
  const row = spellDbc.row(id);
  if (row === undefined) continue;
  for (let e = 0; e < 3; e++) for (const cast of EFFECT_CASTS[spellDbc.u32(row, 71 + e)] ?? []) { spellIds.add(cast); castIds.add(cast); }
}
// Living Bomb's DUMMY effect names its explosion by amount, not by trigger (MAGE l.784): the kit lists it.
const spellRadius = dbc("SpellRadius.dbc");
/** SpellEffectInfo::CalcRadius (SI l.554–571) for a level-80 caster, before SPELLMOD_RADIUS. */
/** SPELL_AURA_PERIODIC_MANA_LEECH (SAD l.127): the one aura type whose effects export EffectValueMultiplier. */
const PERIODIC_MANA_LEECH = 64, PERIODIC_LEECH = 53;
/** SPELL_EFFECT_HEALTH_LEECH (SharedDefines.h): its EffectValueMultiplier is the leech heal's (S l.2925–2946). */
const HEALTH_LEECH = 9;
/** SPELL_EFFECT_JUMP_DEST (SharedDefines.h): its EffectValueMultiplier is CalculateJumpSpeeds' multiplier (SE l.1212–1239). */
const JUMP_DEST = 42;
const radiusOf = (index: number): number => {
  const r = spellRadius.row(index);
  return r === undefined ? 0 : Math.min(spellRadius.f32(r, 1) + spellRadius.f32(r, 2) * LEVEL, spellRadius.f32(r, 3));
};
const castTimes = dbc("SpellCastTimes.dbc"), durations = dbc("SpellDuration.dbc"), spellRanges = dbc("SpellRange.dbc");
const runeCosts = dbc("SpellRuneCost.dbc");
/** ActiveIconID (field 134), which SIC l.5297 reads. */
const activeIcon = new Map<number, number>();
const names = new Map((await records.records("enGB", [...new Set([...spellIds, ...MODULE_DAMAGE])])).map((r) => [r.id, { name: r.name, rank: r.rank ?? "" }]));
/** A spell's record from Spell.dbc, with its cast fields when `withCast`; undefined when Spell.dbc has no row (spell_dbc below). */
const dbcRecord = (id: number, withCast: boolean): SpellOut | undefined => {
  const row = spellDbc.row(id);
  if (row === undefined) return undefined;
  const u = (f: number) => spellDbc.u32(row, f), i32 = (f: number) => u(f) | 0;
  activeIcon.set(id, u(134));
  const effects: SpellOut["effects"] = [];
  const valueOnly: { i: number; points: number; dieSides: number; perLevel: number }[] = [];
  for (let e = 0; e < 3; e++) {
    if (!u(71 + e)) {
      // An effect without an Effect still holds its BasePoints and DieSides (SpellEffectInfo, SI l.326–352), which CalcValue
      // reads whatever the Effect (SI l.409–448): Heart Strike's and Blood Strike's per-disease percent (SE l.3718, l.3767),
      // Improved Death Strike's heal percent (DK l.1656).
      if (i32(80 + e) || i32(74 + e) || spellDbc.f32(row, 77 + e)) valueOnly.push({ i: e, points: i32(80 + e) + (i32(74 + e) > 0 ? 1 : 0), dieSides: i32(74 + e), perLevel: spellDbc.f32(row, 77 + e) });
      continue;
    }
    // AzerothCore's amount: basePoints + 1 when dieSides is 1 (the client's DBC stores one less).
    effects.push({ i: e, effect: u(71 + e), aura: u(95 + e), points: i32(80 + e) + (i32(74 + e) > 0 ? 1 : 0), dieSides: i32(74 + e), perLevel: spellDbc.f32(row, 77 + e),
      bonusMultiplier: spellDbc.f32(row, 229 + e), target: u(86 + e), targetB: u(89 + e), radius: radiusOf(u(92 + e)), misc: i32(110 + e), miscB: i32(113 + e), trigger: u(116 + e), amplitude: u(98 + e), classMask: [u(122 + 3 * e), u(123 + 3 * e), u(124 + 3 * e)],
      // EffectChainTarget (DBC fields 104–106) and EffectDamageMultiplier (fields 216–218, DBC l.1773): SelectImplicitChainTargets
      // (S l.1929–1952) and the launch's multiplier (S l.8630–8633, l.8736–8740).
      chain: u(104 + e), damageMultiplier: spellDbc.f32(row, 216 + e), ...(u(83 + e) ? { mechanic: u(83 + e) } : {}), ...(u(107 + e) ? { item: u(107 + e) } : {}),
      // EffectValueMultiplier (fields 101–103, DBCStructure.h l.1743; SpellEffectInfo::CalcValueMultiplier SI l.533–539): read by the
      // PERIODIC_MANA_LEECH tick (SAE l.6780; S8a2 Task 15, Viper Sting's gain × 3), the PERIODIC_LEECH tick (SAE l.6546–6548) and the
      // HEALTH_LEECH effect's heal (DoAllEffectOnTarget S l.2925–2946; Death Coil 47860, 17 Dec 2026) and the JUMP_DEST effect's speed
      // (CalculateJumpSpeeds SE l.1219–1223: the raw ValueMultiplier; Spirit Wolf Leap 58867), exported for those.
      ...(u(95 + e) === PERIODIC_MANA_LEECH || u(95 + e) === PERIODIC_LEECH || u(71 + e) === HEALTH_LEECH || u(71 + e) === JUMP_DEST ? { valueMultiplier: spellDbc.f32(row, 101 + e) } : {}),
      // EffectPointsPerComboPoint (fields 119–121; SpellEffectInfo::CalcValue SI l.455–459): a finishing move's amount per combo point.
      ...(spellDbc.f32(row, 119 + e) ? { perCombo: spellDbc.f32(row, 119 + e) } : {}) });
  }
  const s: SpellOut = {
    name: names.get(id)?.name ?? "", rank: names.get(id)?.rank ?? "",
    attributes: u(4), stances: u(12), stancesNot: u(14), itemClass: i32(68), itemSubclassMask: i32(69), itemInventoryMask: i32(70),
    icon: u(133), family: u(208), familyFlags: [u(209), u(210), u(211)], school: u(225), effects,
    attributesEx: [5, 6, 7, 8, 9, 10, 11].map(u), procFlags: u(34), procChance: u(35), procCharges: u(36), ...(talentRank.has(id) ? { talentRank: talentRank.get(id)! } : {}),
    dispel: u(2), ...(u(32) ? { auraInterruptFlags: u(32) } : {}), ...(u(3) ? { mechanic: u(3) } : {}), ...(valueOnly.length ? { valueOnly } : {}),
  };
  if (withCast) {
    const cast = castTimes.row(u(28)), duration = durations.row(u(40)), range = spellRanges.row(u(46));
    s.cast = {
      castTime: cast === undefined ? 0 : castTimes.i32(cast, 1), recovery: u(29), categoryRecovery: u(30), category: u(1), gcdCategory: u(205), gcd: u(206),
      duration: duration === undefined ? 0 : durations.i32(duration, 1), maxDuration: duration === undefined ? 0 : durations.i32(duration, 3),
      powerType: i32(41), manaCost: u(42), manaCostPct: u(204), range: range === undefined ? 0 : spellRanges.f32(range, 3),
      // SpellRange.dbc: 1 minimum hostile, 2 minimum friendly, 3 maximum hostile, 4 maximum friendly, 5 flags.
      rangeFriendly: range === undefined ? 0 : spellRanges.f32(range, 4), speed: spellDbc.f32(row, 47),
      dmgClass: u(213), attributesEx: [5, 6, 7, 8, 9, 10, 11].map(u), baseLevel: u(38), spellLevel: u(39), maxLevel: u(37), stackAmount: u(49),
      interruptFlags: u(31), channelInterruptFlags: u(33), maxTargets: u(212), rangeIndex: u(46), targets: u(16),
      // PreventionType (field 214; EffectInterruptCast SE l.3955 reads the interrupted cast's).
      preventionType: u(214),
      rangeFlags: range === undefined ? 0 : spellRanges.u32(range, 5), facing: u(19),
      // Spell::CheckCast S l.6003–6004: Rune Strike needs 56817.
      casterAuraSpell: u(24),
      // S l.6005–6006, SI l.1860–1861, S l.9172–9180: Power Word: Shield 48066 excludes Weakened Soul 6788 at its target (S7a1 Task 3).
      excludeCasterAuraSpell: u(26), excludeTargetAuraSpell: u(27),
      // Spell::CheckCast's aura states (S l.5997–6001; Revenge 57823 reads [1, 0, 0, 0], Rune Strike 56815 [0, 0, 0, 0]).
      auraStates: [u(20), u(21), u(22), u(23)],
      visual: [u(131), u(132)],
      implicitTargetsA: [u(86), u(87), u(88)],
      ...([0, 1, 2, 3, 4, 5, 6, 7].some((r) => i32(52 + r) > 0) ? { reagents: [0, 1, 2, 3, 4, 5, 6, 7].filter((r) => i32(52 + r) > 0).map((r) => [u(52 + r), u(60 + r)] as [number, number]) } : {}),
      ...(u(17) ? { targetCreatureType: u(17) } : {}),
      ...(u(134) ? { activeIcon: u(134) } : {}),
      ...(range !== undefined && spellRanges.f32(range, 1) ? { minRange: spellRanges.f32(range, 1) } : {}),
      ...(range !== undefined && spellRanges.f32(range, 2) ? { minRangeFriendly: spellRanges.f32(range, 2) } : {}),
      ...(runeCosts.row(u(226)) !== undefined ? { runeCost: [1, 2, 3, 4].map((c) => runeCosts.u32(runeCosts.row(u(226))!, c)) as [number, number, number, number] } : {}),
    };
  }
  return s;
};
// A passive spell with a per-level part gets its cast fields too (castAmounts SI l.418–427 needs the spell's levels; the Enhancement Shaman's
// Flametongue Weapon aura 58792, 11 Dec 2026), as a provider spell does below.
for (const id of spellIds) {
  const bare = dbcRecord(id, castIds.has(id));
  const s = bare && !bare.cast && (bare.effects as { perLevel?: number }[]).some((e) => e.perLevel) ? dbcRecord(id, true) : bare;
  if (s) spells[id] = s;
}
// The boss modules' damage spells (bosses/casts.ts MODULE_DAMAGE, stage S2c1) as full records with their cast fields, in a store
// of their own: the runner's taken path (spells/taken.ts) reads their school, damage class and effects; in `spells` the runner's
// aura readers would see the modules' auras. Their triggers are not followed (the runner casts none of them). Each is in Spell.dbc.
const moduleSpells: Record<number, SpellOut> = {};
for (const id of MODULE_DAMAGE) {
  const s = dbcRecord(id, true);
  if (!s) throw new Error(`module damage spell ${id} (bosses/casts.ts MODULE_DAMAGE) is not in Spell.dbc (a spell_dbc record is not built for it)`);
  moduleSpells[id] = s;
}
// Spells only the server has (AzerothCore's spell_dbc, e.g. 72958 "Shaman T10 shoulder visual", Rune Strike's 56817). A cast
// one (castIds) gets its cast fields from the same columns Spell.dbc's fields hold (spell_dbc names them after
// DBCStructure.h: DefenseType is DmgClass, SpellClassSet the family, CumulativeAura the StackAmount, EffectChainAmplitude
// the EffectDamageMultiplier, DBC l.1773).
const missing = [...spellIds].filter((id) => !spells[id]);
if (missing.length) {
  const perEffect = ["Effect", "EffectAura", "EffectBasePoints", "EffectDieSides", "EffectRealPointsPerLevel", "EffectMiscValue", "EffectMiscValueB", "EffectTriggerSpell", "EffectAuraPeriod",
    "ImplicitTargetA", "ImplicitTargetB", "EffectRadiusIndex", "EffectChainTargets", "EffectChainAmplitude", "EffectBonusMultiplier", "EffectMechanic"];
  // EffectSpellClassMask is Spell.dbc fields 122–130, effect by effect, three words each: spell_dbc names effect 1's words
  // EffectSpellClassMaskA_1–A_3, effect 2's B_1–B_3, effect 3's C_1–C_3 (56817's A_2 is its effect 1's word 1, Rune Strike's mask).
  const maskCols = ["A", "B", "C"].flatMap((x) => [1, 2, 3].map((w) => `EffectSpellClassMask${x}_${w}`));
  const single = ["ID", "Name_Lang_enUS", "DispelType", "Attributes", "AttributesEx", "AttributesEx2", "AttributesEx3", "AttributesEx4", "AttributesEx5", "AttributesEx6", "AttributesEx7",
    "ShapeshiftMask", "ShapeshiftExclude", "Targets", "FacingCasterFlags", "CasterAuraSpell", "ExcludeCasterAuraSpell", "ExcludeTargetAuraSpell", "CasterAuraState", "TargetAuraState", "ExcludeCasterAuraState", "ExcludeTargetAuraState", "CastingTimeIndex", "RecoveryTime", "CategoryRecoveryTime", "Category", "InterruptFlags", "AuraInterruptFlags",
    "ChannelInterruptFlags", "ProcTypeMask", "ProcChance", "ProcCharges", "MaxLevel", "BaseLevel", "SpellLevel", "DurationIndex", "PowerType", "ManaCost", "RangeIndex", "Speed",
    "CumulativeAura", "EquippedItemClass", "EquippedItemSubclass", "EquippedItemInvTypes", "SpellIconID", "ManaCostPct", "StartRecoveryCategory", "StartRecoveryTime", "SpellClassSet",
    "SpellClassMask_1", "SpellClassMask_2", "SpellClassMask_3", "MaxTargets", "DefenseType", "SchoolMask", "RuneCostID", "PreventionType", "Mechanic",
    "SpellVisualID_1", "SpellVisualID_2"];
  const cols = [...single, ...[1, 2, 3].flatMap((i) => perEffect.map((c) => `${c}_${i}`)), ...maskCols];
  for (const row of query(`SELECT ${cols.join(",")} FROM spell_dbc WHERE ID IN (${missing.join(",")})`)) {
    // MySQL's text: Number reads the float columns (Speed, EffectRealPointsPerLevel, EffectChainAmplitude, EffectBonusMultiplier).
    const v = (name: string): number => Number(row[cols.indexOf(name)]);
    const id = v("ID");
    const effects: SpellOut["effects"] = [];
    const valueOnly: { i: number; points: number; dieSides: number; perLevel: number }[] = [];
    for (const i of [1, 2, 3]) {
      const ev = (c: string): number => v(`${c}_${i}`);
      const points = ev("EffectBasePoints") + (ev("EffectDieSides") > 0 ? 1 : 0);
      // As in the main loop: an effect without an Effect keeps its base points (SI l.326–352).
      if (!ev("Effect")) {
        if (ev("EffectBasePoints") || ev("EffectDieSides") || ev("EffectRealPointsPerLevel")) valueOnly.push({ i: i - 1, points, dieSides: ev("EffectDieSides"), perLevel: ev("EffectRealPointsPerLevel") });
        continue;
      }
      effects.push({ i: i - 1, effect: ev("Effect"), aura: ev("EffectAura"), points, dieSides: ev("EffectDieSides"),
        perLevel: ev("EffectRealPointsPerLevel"), bonusMultiplier: ev("EffectBonusMultiplier"), target: ev("ImplicitTargetA"), targetB: ev("ImplicitTargetB"), radius: radiusOf(ev("EffectRadiusIndex")),
        misc: ev("EffectMiscValue"), miscB: ev("EffectMiscValueB"), trigger: ev("EffectTriggerSpell"), amplitude: ev("EffectAuraPeriod"),
        classMask: [1, 2, 3].map((w) => v(`EffectSpellClassMask${"ABC"[i - 1]}_${w}`) >>> 0) as [number, number, number], chain: ev("EffectChainTargets"), damageMultiplier: ev("EffectChainAmplitude"),
        ...(ev("EffectMechanic") ? { mechanic: ev("EffectMechanic") } : {}), ...(ev("EffectAura") === PERIODIC_MANA_LEECH || ev("EffectAura") === PERIODIC_LEECH || ev("Effect") === HEALTH_LEECH || ev("Effect") === JUMP_DEST ? { valueMultiplier: ev("EffectMultipleValue") } : {}),
        ...(ev("EffectPointsPerCombo") ? { perCombo: ev("EffectPointsPerCombo") } : {}) });
    }
    const attributesEx = ["AttributesEx", "AttributesEx2", "AttributesEx3", "AttributesEx4", "AttributesEx5", "AttributesEx6", "AttributesEx7"].map((c) => v(c) >>> 0);
    spells[id] = {
      name: row[cols.indexOf("Name_Lang_enUS")]!, rank: "", attributes: v("Attributes") >>> 0, stances: v("ShapeshiftMask"), stancesNot: v("ShapeshiftExclude"), itemClass: v("EquippedItemClass"),
      itemSubclassMask: v("EquippedItemSubclass"), itemInventoryMask: v("EquippedItemInvTypes"), icon: v("SpellIconID"), family: v("SpellClassSet"),
      familyFlags: [v("SpellClassMask_1") >>> 0, v("SpellClassMask_2") >>> 0, v("SpellClassMask_3") >>> 0], school: v("SchoolMask"), effects, attributesEx,
      procFlags: v("ProcTypeMask"), procChance: v("ProcChance"), procCharges: v("ProcCharges"), dispel: v("DispelType"), ...(v("AuraInterruptFlags") ? { auraInterruptFlags: v("AuraInterruptFlags") >>> 0 } : {}), ...(v("Mechanic") ? { mechanic: v("Mechanic") } : {}),
      ...(valueOnly.length ? { valueOnly } : {}),
    };
    if (castIds.has(id)) {
      const cast = castTimes.row(v("CastingTimeIndex")), duration = durations.row(v("DurationIndex")), range = spellRanges.row(v("RangeIndex")), runes = runeCosts.row(v("RuneCostID"));
      spells[id]!.cast = {
        castTime: cast === undefined ? 0 : castTimes.i32(cast, 1), recovery: v("RecoveryTime"), categoryRecovery: v("CategoryRecoveryTime"), category: v("Category"),
        gcdCategory: v("StartRecoveryCategory"), gcd: v("StartRecoveryTime"), duration: duration === undefined ? 0 : durations.i32(duration, 1), maxDuration: duration === undefined ? 0 : durations.i32(duration, 3),
        powerType: v("PowerType"), manaCost: v("ManaCost"), manaCostPct: v("ManaCostPct"), range: range === undefined ? 0 : spellRanges.f32(range, 3),
        rangeFriendly: range === undefined ? 0 : spellRanges.f32(range, 4), speed: v("Speed"), dmgClass: v("DefenseType"),
        attributesEx: [...attributesEx], baseLevel: v("BaseLevel"), spellLevel: v("SpellLevel"), maxLevel: v("MaxLevel"), stackAmount: v("CumulativeAura"), interruptFlags: v("InterruptFlags"),
        channelInterruptFlags: v("ChannelInterruptFlags"), maxTargets: v("MaxTargets"), rangeIndex: v("RangeIndex"), targets: v("Targets"), rangeFlags: range === undefined ? 0 : spellRanges.u32(range, 5),
        facing: v("FacingCasterFlags"), casterAuraSpell: v("CasterAuraSpell"), excludeCasterAuraSpell: v("ExcludeCasterAuraSpell"),
        excludeTargetAuraSpell: v("ExcludeTargetAuraSpell"), preventionType: v("PreventionType"),
        auraStates: [v("CasterAuraState"), v("TargetAuraState"), v("ExcludeCasterAuraState"), v("ExcludeTargetAuraState")],
        visual: [v("SpellVisualID_1"), v("SpellVisualID_2")],
        implicitTargetsA: [v("ImplicitTargetA_1"), v("ImplicitTargetA_2"), v("ImplicitTargetA_3")],
        ...(runes !== undefined ? { runeCost: [1, 2, 3, 4].map((c) => runeCosts.u32(runes, c)) as [number, number, number, number] } : {}),
      };
    }
  }
}
for (const id of spellIds) if (!spells[id]) throw new Error(`neither Spell.dbc nor spell_dbc has ${id}`);
// The exported spells the client cannot name: no row in its Spell.dbc in enGB or in deDE (the records above came from
// spell_dbc). The gateway skips such an id (SpellRecords.ts records), so a page that asks for its name gets none; the pages ask
// for none of them (tests/pages-server-only-spells.test.ts). Rune Strike's window 56817 is one: the client shows it only as
// Rune Strike 56815's button becoming usable (its CasterAuraSpell, S l.6003–6004).
const deSpellBytes = (await ClientArchives.open(config.clientDirectory, "deDE")).read("DBFilesClient\\Spell.dbc");
if (!deSpellBytes) throw new Error("the deDE client has no Spell.dbc");
const deSpellDbc = new Dbc(deSpellBytes, "Spell.dbc");
const serverOnly = [...spellIds, ...MODULE_DAMAGE].filter((id) => spellDbc.row(id) === undefined || deSpellDbc.row(id) === undefined);
// SpellInfoCorrections.cpp (SpellMgr::LoadSpellInfoCorrections, SIC l.39–5430): AzerothCore changes these spells
// when it loads Spell.dbc. Every ApplySpellFix that names an exported spell is here, then the loop over all spells
// (SIC l.5248–5329). A correction to a field the export does not carry is listed with "(not exported)"; a field
// only cast spells carry (duration, speed, spell level, max targets, recovery, category) is set where the spell
// has cast fields. The record's attributesEx and a cast spell's cast.attributesEx are the same fields.
const setAttrEx = (s: SpellOut, ex: number, set: number, clear = 0) => {
  s.attributesEx[ex - 1] = ((s.attributesEx[ex - 1]! | set) & ~clear) >>> 0;
  if (s.cast) s.cast.attributesEx = [...s.attributesEx];
};
/** A correction's RangeEntry (sSpellRangeStore.LookupEntry): the cast fields' ranges and flags from that SpellRange.dbc row. */
const rangeEntry = (s: SpellOut, index: number): void => {
  const r = spellRanges.row(index);
  if (r === undefined || !s.cast) throw new Error(`spell ${s.name}: SpellRange.dbc has no row ${index}, or the spell has no cast fields`);
  s.cast.range = spellRanges.f32(r, 3); s.cast.rangeFriendly = spellRanges.f32(r, 4); s.cast.rangeIndex = index; s.cast.rangeFlags = spellRanges.u32(r, 5);
  const min = spellRanges.f32(r, 1), minFriendly = spellRanges.f32(r, 2);
  if (min || minFriendly) throw new Error(`spell ${s.name}: a corrected range with a minimum is not built`);
};
/**
 * Effects[i], made when Spell.dbc leaves it empty (the export drops effects whose Effect is 0). A fix that sets only the
 * Effect keeps the DBC's BasePoints and DieSides (SpellEffectInfo holds them for every index, SI l.326–352): Elemental
 * Oath's SPELLMOD_EFFECT2 is 10 (SIC l.332–339), so the effect takes its valueOnly entry's points.
 */
const effectOf = (s: SpellOut, i: number): SpellOut["effects"][number] => {
  let e = s.effects.find((x) => x.i === i);
  if (!e) {
    const held = s.valueOnly?.find((x) => x.i === i);
    e = { i, effect: 0, aura: 0, points: held?.points ?? 0, dieSides: held?.dieSides ?? 0, perLevel: held?.perLevel ?? 0, bonusMultiplier: 0, target: 0, targetB: 0, radius: 0, misc: 0, miscB: 0, trigger: 0, amplitude: 0,
      classMask: [0, 0, 0], chain: 0, damageMultiplier: 1 };
    if (held) {
      s.valueOnly = s.valueOnly!.filter((x) => x !== held);
      if (!s.valueOnly.length) delete s.valueOnly;
    }
    s.effects.push(e);
    s.effects.sort((a, b) => a.i - b.i);
  }
  return e;
};
const classMask = (s: SpellOut, i: number, mask: [number, number, number]) => { effectOf(s, i).classMask = mask.map((m) => m >>> 0) as [number, number, number]; };
const orClassMask = (s: SpellOut, i: number, word: number, bits: number) => { const e = effectOf(s, i); e.classMask[word] = (e.classMask[word]! | bits) >>> 0; };
/** SPELL_DAMAGE_CLASS_MAGIC 1 and SpellLevel 0, with `base` BaseLevel 0 as well (cast spells only). */
const magicLevel0 = (s: SpellOut, base: boolean): void => { if (s.cast) { s.cast.dmgClass = 1; s.cast.spellLevel = 0; if (base) s.cast.baseLevel = 0; } };
const setClassMaskWords = (s: SpellOut, i: number, w0: number, w2: number) => { const e = effectOf(s, i); e.classMask[0] = w0 >>> 0; e.classMask[2] = w2 >>> 0; };
// SharedDefines.h (SD) bits used below.
const ATTR1_ALLOW_WHILE_STEALTHED = 0x20, ATTR1_NO_REFLECTION = 0x80, ATTR1_NO_THREAT = 0x400;                // SD l.412, 414, 417
const ATTR1_NO_REDIRECTION = 0x8, ATTR3_IGNORE_CASTER_MODIFIERS = 0x20000000;  // SD l.410, 510
const ATTR2_IGNORE_LINE_OF_SIGHT = 0x4;                                                                       // SD l.446
const ATTR3_COMPLETELY_BLOCKED = 0x8, ATTR3_DOT_STACKING_RULE = 0x80, ATTR3_SUPPRESS_CASTER_PROCS = 0x10000;  // SD l.484, 488, 497
const ATTR3_SUPPRESS_TARGET_PROCS = 0x20000, ATTR3_CAN_PROC_FROM_PROCS = 0x04000000;                          // SD l.498, 507
const ATTR3_ALWAYS_HIT = 0x00040000;                                                                           // SD l.499
const ATTR4_DAMAGE_DOESNT_BREAK_AURAS = 0x4000, ATTR6_NO_CATEGORY_COOLDOWN_MODS = 0x80000000;                 // SD l.532, 623
const ATTR7_DONT_CAUSE_SPELL_PUSHBACK = 0x40;                                                                 // SD l.635
/** [the spells, the fix], in the file's order: a later fix for a spell runs after an earlier one, as at load. */
const CORRECTIONS: [readonly number[], (s: SpellOut) => void][] = [
  // SIC l.182–192: Glyph of Life Tap, Heart of the Crusader, Rapid Killing.
  [[63320, 20335, 20336, 20337, 53228, 53232], (s) => setAttrEx(s, 3, ATTR3_CAN_PROC_FROM_PROCS)],
  // SIC l.217–224: MaxAffectedTargets 3 (Divine Storm's heal 54172; Spread Shot 37790 and Flaming Spear 66588 are not exported).
  [[54172], (s) => { if (s.cast) s.cast.maxTargets = 3; }],
  // SIC l.226–231: Divine Storm's dummy 54171: 3 targets, IGNORE_LINE_OF_SIGHT.
  [[54171], (s) => { if (s.cast) s.cast.maxTargets = 3; setAttrEx(s, 2, ATTR2_IGNORE_LINE_OF_SIGHT); }],
  // SIC l.233–237: Divine Storm's damage.
  // SIC l.400–406: Tremor Totem's instant pulse (Earthbind Totem 6474 is not exported).
  [[8145], (s) => setAttrEx(s, 5, 0x00000200)],
  [[53385], (s) => { if (s.cast) s.cast.maxTargets = 4; }],
  // SIC l.261–277: ProcCharges 1 (Hot Streak 48108, Clearcasting 34754, Fireball! 57761 and others).
  [[17941, 22008, 31834, 34754, 34936, 48108, 51124, 54741, 64823, 34477, 18820, 57761], (s) => { s.procCharges = 1; }],
  // SIC l.279–283: Tidal Waves.
  [[53390], (s) => { s.procCharges = 2; }],
  // SIC l.1150–1156: Fingers of Frost's 44544: Dispel NONE, SPELL_ATTR4_CANNOT_BE_STOLEN 0x40 (SD l.524), effect 0's class mask (the Frost Mage,
  // 17 Dec 2026).
  [[44544], (s) => { s.dispel = 0; setAttrEx(s, 4, 0x40); classMask(s, 0, [685904631, 1151040, 32]); }],
  // SIC l.1158–1163: Fingers of Frost's visual buff 74396: ProcCharges 2, StackAmount 0 (cast spells only carry it).
  [[74396], (s) => { s.procCharges = 2; if (s.cast) s.cast.stackAmount = 0; }],
  // SIC l.332–339: Elemental Oath's effect 2 is a flat SPELLMOD_EFFECT2 (SpellDefines.h l.96) on Elemental Mastery.
  [[51466, 51470], (s) => { const e = effectOf(s, 1); e.effect = 6; e.aura = 107; e.misc = 12; classMask(s, 1, [0, 0x00004000, 0]); }],
  // SIC l.347–351: Natural Shapeshifter's duration 21 (only cast spells carry a duration).
  [[16834, 16835], (s) => { if (s.cast) { const d = durations.row(21)!; s.cast.duration = durations.i32(d, 1); s.cast.maxDuration = durations.i32(d, 3); } }],
  // SIC l.385–391: Wind Shear's effect 1 SPELL_EFFECT_MODIFY_THREAT_PERCENT 125, BasePoints −6.
  [[57994], (s) => { const e = effectOf(s, 1); e.effect = 125; e.points = -6 + (e.dieSides > 0 ? 1 : 0); }],
  // SIC l.4003–4012: Chaos Bolt Passive's effect 1 APPLY_AURA of SPELL_AURA_MOD_ABILITY_IGNORE_TARGET_RESIST 270 (SAD l.333), BasePoints 100,
  // TARGET_UNIT_CASTER, misc 127, class mask [1] 0x00020000 (Chaos Bolt). `points` holds the +1 of a die (as Wind Shear's).
  [[58284], (s) => { const e = effectOf(s, 1); e.effect = 6; e.aura = 270; e.points = 100 + (e.dieSides > 0 ? 1 : 0); e.target = 1; e.misc = 127; e.classMask = [e.classMask[0], 0x00020000, e.classMask[2]]; }],
  // SIC l.786–790: Chains of Ice's effect 2 (a DUMMY) is taken away.
  [[45524], (s) => { s.effects = s.effects.filter((e) => e.i !== 2); }],
  // SIC l.408–412: Marked for Death.
  [[53241, 53243, 53244, 53245, 53246], (s) => classMask(s, 0, [399361, 276955137, 1])],
  // SIC l.414–421: Exploit Weakness, Devious Minds: TARGET_UNIT_CASTER 1, TARGET_UNIT_PET 5 (SD l.1414, 1418).
  [[70728, 70840], (s) => { const e = effectOf(s, 0); e.target = 1; e.targetB = 5; }],
  // Culling the Herd's 70893 (SIC l.423–428): TARGET_UNIT_CASTER and TARGET_UNIT_MASTER 27 (S8a2 Task 1).
  [[70893], (s) => { const e = effectOf(s, 0); e.target = 1; e.targetB = 27; }],
  // Wild Hunt (SIC l.624–631): both effects APPLY_AURA DUMMY, so GetDummyAuraEffect(SPELLFAMILY_PET, 3748, …) finds them (S8a2 Task 1).
  [[62758, 62762], (s) => { for (const i of [0, 1]) { const e = effectOf(s, i); e.effect = 6; e.aura = 4; } }],
  // Kill Command's 34027 (and Overpower's 37529, SIC l.683–688): ProcCharges 0 (S8a2 Task 1).
  [[34027, 37529], (s) => { s.procCharges = 0; }],
  // SIC l.507–516: Improved Devotion Aura.
  [[20138, 20139, 20140], (s) => setClassMaskWords(s, 1, 0, 0x2000000)],
  // SIC l.518–528: Improved Concentration Aura.
  [[20254, 20255, 20256], (s) => { setClassMaskWords(s, 1, 0, 0x4000000); setClassMaskWords(s, 2, 0, 0x4000000); }],
  // SIC l.530–538: Swift Retribution; l.540–545: Sanctified Retribution.
  [[53379, 53484, 53648, 31869], (s) => setClassMaskWords(s, 0, 0, 0x8000000)],
  // SIC l.583–589: Hand of Sacrifice, Divine Sacrifice.
  [[6940, 64205], (s) => setAttrEx(s, 7, ATTR7_DONT_CAUSE_SPELL_PUSHBACK)],
  // SIC l.591–595: Seal of Command's trigger may proc.
  [[20424], (s) => setAttrEx(s, 3, 0, ATTR3_SUPPRESS_CASTER_PROCS)],
  // SIC l.597–601: Vindication.
  [[67, 26017], (s) => { effectOf(s, 0).misc = 0; }],
  // SIC l.651–655: Silencing Shot (only cast spells carry a speed).
  [[34490, 41084, 42671], (s) => { if (s.cast) s.cast.speed = 0; }],
  // SIC l.43–58: SPELL_ATTR3_ALWAYS_HIT for Explosive Shot's damage 53352 (the Survival Hunter, 17 Dec 2026) and Slam's and Execute's
  // triggered spells 50783 and 20647 (l.54–55; the Fury parity stage, 18 Dec 2026: without it the engine rolled a second miss, dodge,
  // parry and block on the triggered hit after 47475's and 47471's own roll). Thorns' ranks are not in the data.
  [[53352, 50783, 20647], (s) => setAttrEx(s, 3, ATTR3_ALWAYS_HIT)],
  // SIC l.664–668: Hunter's Mark, every rank: SPELL_DAMAGE_CLASS_MAGIC (cast spells only), SPELL_ATTR3_ALWAYS_HIT 0x40000 (SD l.499).
  [[1130, 14323, 14324, 14325, 53338], (s) => { if (s.cast) s.cast.dmgClass = 1; setAttrEx(s, 3, ATTR3_ALWAYS_HIT); }],
  // SIC l.670–681: Explosive Trap Effect, every rank: SPELL_DAMAGE_CLASS_MAGIC (cast spells only; 49065 is the trap's, 17 Dec 2026).
  [[13812, 14314, 14315, 27026, 49064, 49065], (s) => { if (s.cast) s.cast.dmgClass = 1; }],
  // SIC l.745–749: Envenom, every rank: Dispel = DISPEL_NONE (the Assassination Rogue, 17 Dec 2026). Then SpellMgr::
  // LoadSpellInfoCustomAttributes (SM l.3541–3553, after the corrections): its effects 0 and 2 swap places (the SCHOOL_DAMAGE becomes effect
  // 2, the Deadly Poison chance's ADD_FLAT_MODIFIER effect 0). The struct copy keeps each one's own EffectIndex, read only by SpellInfo's
  // immunity and an aura's HasEffect (SI l.2520, l.2665, SAU l.1132), none of which an Envenom reaches here [I].
  [[32645, 32684, 57992, 57993], (s) => {
    s.dispel = 0;
    for (const e of s.effects) e.i = e.i === 0 ? 2 : e.i === 2 ? 0 : e.i;
    s.effects.sort((a, b) => a.i - b.i);
    if (s.valueOnly?.length) throw new Error(`spell ${s.name}: Envenom's effect swap with value-only effects is not built`);
  }],
  // SIC l.729–735: Overkill's counter 58428 (Master of Subtlety's 31666 below): effect 0 becomes SPELL_EFFECT_SCRIPT_EFFECT 77 (no aura: the rogue case
  // of Spell::EffectScriptEffect, SE l.4194–4206; the Assassination Rogue, 17 Dec 2026).
  [[58428], (s) => { const e = effectOf(s, 0); e.effect = 77; e.aura = 0; }],
  // SIC l.772–776: Killing Spree.
  [[51690], (s) => setAttrEx(s, 1, ATTR1_ALLOW_WHILE_STEALTHED)],
  // SIC l.778–784: Blood Tap's visual 47804 (EffectActivateRune's cast): effects 1 and 2 removed, RuneCostID 442 (SpellRuneCost.dbc:
  // no runes, no runic power).
  [[47804], (s) => {
    effectOf(s, 1).effect = 0;
    effectOf(s, 2).effect = 0;
    const r = runeCosts.row(442);
    if (r === undefined) throw new Error("SIC l.778–784: SpellRuneCost.dbc has no row 442");
    if (s.cast) s.cast.runeCost = [1, 2, 3, 4].map((c) => runeCosts.u32(r, c)) as [number, number, number, number];
  }],
  // SIC l.840–844: Pestilence's effect 2 TargetA TARGET_DEST_TARGET_ENEMY 53 (Spell.dbc: TARGET_DEST_DEST 87).
  [[50842], (s) => { effectOf(s, 2).target = 53; }],
  // SIC l.846–851: Horn of Winter.
  [[57330, 57623], (s) => { effectOf(s, 1).target = 0; setAttrEx(s, 2, ATTR2_IGNORE_LINE_OF_SIGHT); }],
  // SIC l.858–862: Blood-Caked Blade's strike 50463: SPELL_ATTR3_SUPPRESS_CASTER_PROCS (S12a2 Task 4).
  [[50463], (s) => setAttrEx(s, 3, ATTR3_SUPPRESS_CASTER_PROCS)],
  // SIC l.853–857: Scourge Strike's shadow part 70890: SPELL_ATTR3_SUPPRESS_CASTER_PROCS (the Unholy Death Knight, 18 Dec 2026).
  [[70890], (s) => setAttrEx(s, 3, ATTR3_SUPPRESS_CASTER_PROCS)],
  // SIC l.898–902: Frost Strike.
  [[49143, 51416, 51417, 51418, 51419, 55268], (s) => setAttrEx(s, 3, ATTR3_COMPLETELY_BLOCKED)],
  // SIC l.904–908: Death Knight T10 Tank 2P: SPELL_AURA_ADD_PCT_MODIFIER.
  [[70650], (s) => { effectOf(s, 0).aura = 108; }],
  // SIC l.917–921: Improved Earth Shield: SPELLMOD_DAMAGE 0 (SpellDefines.h l.84).
  [[51560, 51561], (s) => { effectOf(s, 1).misc = 0; }],
  // SIC l.923–928: Tidal Force: duration 18 (cast spells only), no charges.
  [[55166, 55198], (s) => { if (s.cast) { const d = durations.row(18)!; s.cast.duration = durations.i32(d, 1); s.cast.maxDuration = durations.i32(d, 3); } s.procCharges = 0; }],
  // SIC l.948–952: Stormstrike.
  [[17364], (s) => setAttrEx(s, 3, ATTR3_DOT_STACKING_RULE)],
  // The totems' spells (17 Dec 2026, src/engine/totems.ts). SIC l.133–143: Wrath of Air Totem's aura 2895, effect 0 at TARGET_UNIT_CASTER
  // with no TargetB (Spell.dbc: 18/33).
  [[2895], (s) => { const e = effectOf(s, 0); e.target = 1; e.targetB = 0; }],
  // SIC l.954–959: Strength of Earth's aura 58646, effects 1 and 2 with effect 0's radius (Spell.dbc: effect 2's radius index 0).
  [[58646], (s) => { const r = effectOf(s, 0).radius; effectOf(s, 1).radius = r; effectOf(s, 2).radius = r; }],
  // SIC l.961–966: Flametongue Totem's aura 58655, every effect at TARGET_UNIT_CASTER with no TargetB (Spell.dbc: 22/33).
  [[58655], (s) => { for (const e of s.effects) { e.target = 1; e.targetB = 0; } }],
  // SIC l.930–937: Healing Stream Totem's heal 52042: SpellLevel and BaseLevel 0, SPELL_DAMAGE_CLASS_MAGIC, SpellRange 5 (40 yd).
  [[52042], (s) => { if (s.cast) { s.cast.spellLevel = 0; s.cast.baseLevel = 0; s.cast.dmgClass = 1; rangeEntry(s, 5); } }],
  // SIC l.4124–4129: Mana Tide Totem's energize 39609: SpellRange 5 (40 yd).
  [[39609], (s) => { if (s.cast) rangeEntry(s, 5); }],
  // SIC l.4326–4330: Healing Stream's and Mana Tide's spells: SPELL_ATTR2_IGNORE_LINE_OF_SIGHT.
  [[52042, 58761, 39610, 39609], (s) => setAttrEx(s, 2, ATTR2_IGNORE_LINE_OF_SIGHT)],
  // SIC l.353–359: Ebon Plague: family flags word 2 0x10, effect 1 SPELL_AURA_MOD_DAMAGE_PERCENT_TAKEN 87, SPELL_ATTR3_DOT_STACKING_RULE
  // (spell group 1101's same-effect guess reads it, stage S5a1).
  [[51735, 51734, 51726], (s) => { s.familyFlags[2] = 0x10; effectOf(s, 1).aura = 87; setAttrEx(s, 3, ATTR3_DOT_STACKING_RULE); }],
  // SIC l.495–499: Improved Devotion Aura's healing aura 63514: family flags word 0 0, word 2 0x2000000.
  [[63514], (s) => { s.familyFlags[0] = 0; s.familyFlags[2] = 0x2000000; }],
  // SIC l.567–581: the judgements and Judgements of the Just: SPELL_ATTR3_SUPPRESS_CASTER_PROCS.
  [[20184, 20185, 20186, 20267, 20268, 68055], (s) => setAttrEx(s, 3, ATTR3_SUPPRESS_CASTER_PROCS)],
  // SIC l.989–1001: Heroism, Bloodlust: SPELL_ATTR2_IGNORE_LINE_OF_SIGHT; ExcludeTargetAuraSpell Exhaustion 57723, Sated 57724 (cast spells
  // only; S7a1 Task 3). heroism.ts applies them itself and does not cast Heroism through the runner, so no precast reads them.
  [[32182], (s) => { setAttrEx(s, 2, ATTR2_IGNORE_LINE_OF_SIGHT); if (s.cast) s.cast.excludeTargetAuraSpell = 57723; }],
  [[2825], (s) => { setAttrEx(s, 2, ATTR2_IGNORE_LINE_OF_SIGHT); if (s.cast) s.cast.excludeTargetAuraSpell = 57724; }],
  // SIC l.1136–1140: Chilled (Frost Armor, Ice Armor): SPELL_PREVENTION_TYPE_NONE (cast spells only).
  [[6136, 7321], (s) => { if (s.cast) s.cast.preventionType = 0; }],
  // SIC l.1276–1282: Faerie Fire, Faerie Fire (Feral): SPELL_ATTR1_IMMUNITY_TO_HOSTILE_AND_FRIENDLY_EFFECTS 0x10000 (SD l.423) cleared.
  [[770, 16857], (s) => setAttrEx(s, 1, 0, 0x00010000)],
  // SIC l.1338–1343: Aspect of the Viper's effect 2 becomes SPELL_EFFECT_APPLY_AURA, SPELL_AURA_DUMMY 4 at TargetA 1 (TARGET_UNIT_CASTER): the
  // holder of spell_hun_aspect_of_the_viper's mana proc (HUN l.389–447).
  [[34074], (s) => { const e = effectOf(s, 2); e.effect = 6; e.target = 1; e.aura = 4; }],
  // SIC l.501–505: Sanctified Retribution 63531: family flags word 0 0, word 2 0x8000000.
  [[63531], (s) => { s.familyFlags[0] = 0; s.familyFlags[2] = 0x8000000; }],
  // SIC l.4507–4511: Battle Shout; l.4543–4547: Prayer of Shadow Protection: SPELL_ATTR2_IGNORE_LINE_OF_SIGHT (provider spells, S5a1).
  [[2048, 5242, 6192, 6673, 11549, 11550, 11551, 25289, 47436, 27683, 39374, 48170], (s) => setAttrEx(s, 2, ATTR2_IGNORE_LINE_OF_SIGHT)],
  // SIC l.4579–4583: Dalaran Brilliance: SPELL_ATTR2_IGNORE_LINE_OF_SIGHT.
  [[61316], (s) => setAttrEx(s, 2, ATTR2_IGNORE_LINE_OF_SIGHT)],
  // SIC l.1031–1035: Everlasting Affliction adds Corruption; l.1037–1041: Death's Embrace adds Drain Soul.
  [[47201, 47202, 47203, 47204, 47205], (s) => orClassMask(s, 1, 0, 2)],
  [[47198, 47199, 47200], (s) => orClassMask(s, 1, 0, 0x4000)],
  // SIC l.1065–1069: Combustion 11129's Dispel = DISPEL_NONE (exported since the record carries its dispel type, 17 Dec 2026).
  [[11129], (s) => { s.dispel = 0; }],
  // SIC l.1078–1084: Living Bomb's explosions.
  [[44461, 55361, 55362], (s) => {
    setAttrEx(s, 3, ATTR3_SUPPRESS_TARGET_PROCS);
    setAttrEx(s, 4, ATTR4_DAMAGE_DOESNT_BREAK_AURAS);
    setAttrEx(s, 1, ATTR1_NO_REFLECTION);
  }],
  // SIC l.1086–1090: Evocation gets SPELL_INTERRUPT_FLAG_INTERRUPT 0x08 (SpellDefines.h l.37).
  [[12051], (s) => { if (s.cast) s.cast.interruptFlags = (s.cast.interruptFlags | 0x8) >>> 0; }],
  // SIC l.1112–1115: Burnout's trigger, SPELL_EFFECT_POWER_BURN 62 (SD l.828).
  [[44450], (s) => { effectOf(s, 0).effect = 62; }],
  // SIC l.1165–1169: Glyph of Blocking.
  [[58375], (s) => { effectOf(s, 0).trigger = 58374; }],
  // SIC l.1194–1199: Vigilance: SPELLFAMILY_WARRIOR 4 (SD l.3788).
  [[50720], (s) => { s.family = 4; }],
  // SIC l.1215–1226: Hymn of Hope's tick 64904: effect 1 SPELL_AURA_MOD_INCREASE_ENERGY_PERCENT 132; effect 2 takes effect 0's Effect
  // (SPELL_EFFECT_ENERGIZE_PCT 137), DieSides, BasePoints, RadiusEntry and, as its TargetA, effect 0's TargetB; effect 0 emptied (its
  // Effect 0: the export drops it). Effect 2's MiscValue and TargetB stay its own (Spell.dbc: 0, POWER_MANA, and none).
  [[64904], (s) => {
    const e0 = effectOf(s, 0), e1 = effectOf(s, 1), e2 = effectOf(s, 2);
    e1.aura = 132;
    e2.effect = e0.effect;
    e0.effect = 0;
    e2.dieSides = e0.dieSides;
    e2.target = e0.targetB;
    e2.radius = e0.radius;
    e2.points = e0.points;
  }],
  // SIC l.1228–1233: Divine Hymn's heal 64844: SPELL_DAMAGE_CLASS_MAGIC, SpellLevel 0 (cast spells only).
  [[64844], (s) => { if (s.cast) { s.cast.dmgClass = 1; s.cast.spellLevel = 0; } }],
  // SIC l.1235–1254: Spiritual Healing, Divine Providence, Twin Disciplines affect Prayer of Mending.
  [[14898, 15349, 15354, 15355, 15356, 47562, 47564, 47565, 47566, 47567, 47586, 47587, 47588, 52802, 52803], (s) => orClassMask(s, 0, 1, 0x20)],
  // SIC l.1256–1261: Lifebloom's final bloom: SPELL_DAMAGE_CLASS_MAGIC, SpellLevel 0 (cast spells only), family flags (0, 0x10, 0).
  [[33778], (s) => { if (s.cast) { s.cast.dmgClass = 1; s.cast.spellLevel = 0; } s.familyFlags = [0, 0x10, 0]; }],
  // SIC l.1270–1274: Item T10 Restoration 4P Bonus's Rejuvenation: SPELL_ATTR3_IGNORE_CASTER_MODIFIERS 0x20000000 (SD l.510).
  [[70691], (s) => setAttrEx(s, 3, 0x20000000)],
  // SIC l.813–818: Wandering Plague's damage 50526: SPELL_ATTR3_IGNORE_CASTER_MODIFIERS 0x20000000 and SPELL_ATTR3_SUPPRESS_TARGET_PROCS (SD l.510, 498).
  [[50526], (s) => setAttrEx(s, 3, 0x20000000 | ATTR3_SUPPRESS_TARGET_PROCS)],
  // The boss modules' damage spells (moduleSpells), SIC l.2772–2876. Saber Lash (Bone Slice): effect 0 radius EFFECT_RADIUS_5_YARDS 8
  // (SpellMgr.h l.409). Impaled: effect 0 (the stun) removed. Coldflame's damage: radius EFFECT_RADIUS_3_YARDS 15 (SpellMgr.h l.416),
  // SPELL_ATTR4_NO_CAST_LOG 0x1 (SD l.518) cleared. Bone Storm's tick and Boiling Blood: radius EFFECT_RADIUS_100_YARDS 12
  // (SpellMgr.h l.413). Mark of the Fallen Champion's damage: SPELL_ATTR3_SUPPRESS_CASTER_PROCS cleared.
  [[69055], (s) => { effectOf(s, 0).radius = radiusOf(8); }],
  [[69065], (s) => { effectOf(s, 0).effect = 0; }],
  [[69146], (s) => { effectOf(s, 0).radius = radiusOf(15); setAttrEx(s, 4, 0, 0x1); }],
  [[69075, 72385], (s) => { effectOf(s, 0).radius = radiusOf(12); }],
  [[72255], (s) => setAttrEx(s, 3, 0, ATTR3_SUPPRESS_CASTER_PROCS)],
  // SIC l.3684–3693: Bauble of True Blood, Althor's Abacus: SPELL_DAMAGE_CLASS_MAGIC, spell level 0 (cast spells only).
  [[71646, 71607, 71610, 71641], (s) => { if (s.cast) { s.cast.dmgClass = 1; s.cast.spellLevel = 0; } }],
  // SIC l.3891–3897: Light's Beacon.
  [[53651], (s) => { setAttrEx(s, 1, ATTR1_NO_THREAT); setAttrEx(s, 2, ATTR2_IGNORE_LINE_OF_SIGHT); setAttrEx(s, 3, ATTR3_DOT_STACKING_RULE); }],
  // SIC l.4873–4877: Auto Shot: CastTimeEntry 1 (0 s; cast spells only), InterruptFlags without SPELL_INTERRUPT_UNK 0x20 (SpellDefines.h l.39).
  [[75], (s) => {
    if (!s.cast) return;
    const r = castTimes.row(1);
    if (r === undefined) throw new Error("SIC l.4873–4877: SpellCastTimes.dbc has no row 1");
    s.cast.castTime = castTimes.i32(r, 1);
    s.cast.interruptFlags = (s.cast.interruptFlags & ~0x20) >>> 0;
  }],
  // SIC l.3969–3974: Mortal Shots: effect 2 removed.
  [[19485, 19487, 19488, 19489, 19490], (s) => { orClassMask(s, 0, 0, 0x00004000); effectOf(s, 1).effect = 0; }],
  // SIC l.3991–4001: the judgements lose SPELL_ATTR3_SUPPRESS_TARGET_PROCS, so they add threat and combat (HandleThreatSpells,
  // S l.5794–5795) and proc on their target (S6b: the reference server's threat updates count their SpellLevel threat).
  [[20271, 57774, 20425, 32220, 53407, 53408, 53725], (s) => setAttrEx(s, 3, 0, ATTR3_SUPPRESS_TARGET_PROCS)],
  // SIC l.4111–4115: Everlasting Affliction's trigger: SPELL_SCHOOL_MASK_SHADOW 32.
  [[47422], (s) => { s.school = 32; }],
  // SIC l.4177–4181: Elemental Mastery.
  [[16166], (s) => classMask(s, 0, [0x00000003, 0x00001000, 0])],
  // SIC l.4519–4541, 4597–4601: Prayer of Fortitude, Gift of the Wild, Arcane Brilliance, Prayer of Spirit, Renewed Hope.
  [[21562, 21564, 25392, 48162, 21849, 21850, 26991, 48470, 69381, 23028, 27127, 43002, 27681, 32999, 48074, 63944], (s) => setAttrEx(s, 2, ATTR2_IGNORE_LINE_OF_SIGHT)],
  // SIC l.1092–1096: the Mirror Image's Fire Blast 59637 and the glyphed Water Elemental's Waterbolt 72898 (17 Dec 2026):
  // SPELL_DAMAGE_CLASS_MAGIC (31707 is not exported).
  [[59637, 72898], (s) => { if (s.cast) s.cast.dmgClass = 1; }],
  // SIC l.1104–1109: Summon Water Elemental (permanent) 70908: effect 0 SPELL_EFFECT_SUMMON_PET 56 ("treat it as pet"; Spell.dbc: SUMMON 28).
  [[70908], (s) => { effectOf(s, 0).effect = 56; }],
  // SIC l.1116–1121: the Mirror Image summons: effect 0 at TARGET_DEST_CASTER 18, RadiusEntry 0 (no radius).
  [[58831, 58833, 58834, 65047], (s) => { const e = effectOf(s, 0); e.target = 18; e.radius = 0; }],
  // SIC l.1123–1127: Initialize Images 58836: effect 1 (FORCE_DESELECT) at TARGET_UNIT_CASTER 1.
  [[58836], (s) => { effectOf(s, 1).target = 1; }],
  // SIC l.1142–1148: the Mirror Image's Frostbolt 59638: SPELL_DAMAGE_CLASS_MAGIC, SPELLFAMILY_MAGE 3, family flags 0x20, 0, 0.
  [[59638], (s) => { if (s.cast) s.cast.dmgClass = 1; s.family = 3; s.familyFlags = [0x20, 0, 0]; }],
  // SIC l.4724–4732: the warrior stances' passives.
  [[2457, 2458, 7376], (s) => setAttrEx(s, 3, ATTR3_SUPPRESS_CASTER_PROCS)],
  // SIC l.4946–4970: Heart of the Crusader's effect 2: an APPLY_AURA DUMMY on TARGET_UNIT_TARGET_ENEMY 6 (SD l.1419],
  // triggering its rank's debuff.
  ...([[20335, 21183], [20336, 54498], [20337, 54499]] as const).map(([id, debuff]): [readonly number[], (s: SpellOut) => void] => [[id], (s) => {
    const e = effectOf(s, 1); e.effect = 6; e.target = 6; e.aura = 4; e.trigger = debuff;
  }]),  // SIC l.723–726: Master of Subtlety 31221–31223: SPELLFAMILY_ROGUE 8 (the Subtlety Rogue, 17 Dec 2026).
  [[31221, 31222, 31223], (s) => { s.family = 8; }],
  // SIC l.728–735: Master of Subtlety's 31666: effect 0 SPELL_EFFECT_SCRIPT_EFFECT 77 (EffectScriptEffect's rogue case, SE l.4180–4192; the
  // Subtlety Rogue, 17 Dec 2026; Overkill's 58428 above).
  [[31666], (s) => { effectOf(s, 0).effect = 77; }],
  // The kit comparison (19–20 Dec 2026) found two of these missing (63675, 52752); the rest came from holding the whole file against the
  // exported spells.
  // SIC l.354–359: Ebon Plague: family flags [2] 0x10, effect 1 a MOD_DAMAGE_PERCENT_TAKEN 87, SPELL_ATTR3_DOT_STACKING_RULE.
  [[51735, 51734, 51726], (s) => { s.familyFlags[2] = 0x10; effectOf(s, 1).aura = 87; setAttrEx(s, 3, ATTR3_DOT_STACKING_RULE); }],
  // SIC l.317–330: Master Shapeshifter's boosts: Stances of the cat (FORM_CAT 1), moonkin (31) and Tree of Life (2) alone.
  [[48420], (s) => { s.stances = 1; }],
  [[48421], (s) => { s.stances = 1 << 30; }],
  [[48422], (s) => { s.stances = 2; }],
  // SIC l.394–398: Improved Devouring Plague's damage: BonusMultiplier 0, SPELL_ATTR3_IGNORE_CASTER_MODIFIERS.
  [[63675], (s) => { effectOf(s, 0).bonusMultiplier = 0; setAttrEx(s, 3, ATTR3_IGNORE_CASTER_MODIFIERS); }],
  // SIC l.547–553: Seal of Light's heal: SpellLevel 0, BaseLevel 0, SPELL_DAMAGE_CLASS_MAGIC.
  [[20167], (s) => magicLevel0(s, true)],
  // SIC l.555–559: Hand of Reckoning; l.1015–1019: Shadowflame's DoTs: SPELL_ATTR1_NO_REDIRECTION.
  [[62124, 47960, 61291], (s) => setAttrEx(s, 1, ATTR1_NO_REDIRECTION)],
  // SIC l.604–607: Arcane Missiles' missiles; l.737–740: Slice and Dice; l.1291–1294: Feral Charge (Cat)'s leap and daze.
  [[5143, 5144, 5145, 8416, 8417, 10211, 10212, 25345, 27075, 38699, 38704, 42843, 42846, 5171, 6774, 50259, 61138, 61132], (s) => setAttrEx(s, 3, ATTR3_SUPPRESS_TARGET_PROCS)],
  // SIC l.610–614: Glyph of Holy Light's heal; l.617–623: Beacon of Light's copies (without SPELL_ATTR6_IGNORE_HEALTH_MODIFIERS 0x08000000).
  [[54968], (s) => { setAttrEx(s, 3, ATTR3_IGNORE_CASTER_MODIFIERS); if (s.cast) s.cast.dmgClass = 1; }],
  [[53652, 53653, 53654], (s) => { setAttrEx(s, 3, ATTR3_IGNORE_CASTER_MODIFIERS); setAttrEx(s, 6, 0, 0x08000000); if (s.cast) s.cast.dmgClass = 1; }],
  // SIC l.691–694: Kindred Spirits: SPELL_ATTR4_ALLOW_ENETRING_ARENA 0x00200000 (SD l.539), which nothing here reads: left out.
  // SIC l.697–700: Chimera Shot's serpent damage; l.984–987: Ancestral Awakening's heal.
  [[53353, 52752], (s) => setAttrEx(s, 3, ATTR3_IGNORE_CASTER_MODIFIERS)],
  // SIC l.767–770, 2227–2230: Killing Spree's jump: RangeEntry 6 (100 yd), its teleport RangeEntry 2 (combat range).
  [[57840], (s) => rangeEntry(s, 6)],
  [[57842], (s) => rangeEntry(s, 2)],
  // SIC l.793–799: Impurity: effect 0 an APPLY_AURA DUMMY on the caster, SPELLFAMILY_DEATHKNIGHT 15.
  [[49220, 49633, 49635, 49636, 49638], (s) => { const e = effectOf(s, 0); e.effect = 6; e.aura = 4; e.target = 1; s.family = 15; }],
  // SIC l.828–832: Death and Decay's damage: SPELL_ATTR2_IGNORE_LINE_OF_SIGHT, SPELL_ATTR6_IGNORE_PHASE_SHIFT 0x2000 (SD l.605).
  [[52212], (s) => { setAttrEx(s, 2, ATTR2_IGNORE_LINE_OF_SIGHT); setAttrEx(s, 6, 0x2000); }],
  // SIC l.910–915: Lightning Overload's copies: no cooldown, SPELL_ATTR6_IGNORE_CASTER_DAMAGE_MODIFIERS 0x20000000 (SD l.621).
  [[45297, 45284], (s) => { if (s.cast) { s.cast.recovery = 0; s.cast.categoryRecovery = 0; } setAttrEx(s, 6, 0x20000000); }],
  // SIC l.940–946: Earth Shield's heal: SpellLevel 0, BaseLevel 0, SPELL_DAMAGE_CLASS_MAGIC, SPELL_ATTR3_IGNORE_CASTER_MODIFIERS.
  [[379], (s) => { magicLevel0(s, true); setAttrEx(s, 3, ATTR3_IGNORE_CASTER_MODIFIERS); }],
  // SIC l.1010–1013: Unstable Affliction's backfire: SPELL_PREVENTION_TYPE_NONE 0.
  [[31117], (s) => { if (s.cast) s.cast.preventionType = 0; }],
  // SIC l.1044–1052: Improved Demonic Tactics: effect 1 as effect 0; their MiscValues SPELLMOD_EFFECT1 3 and SPELLMOD_EFFECT2 12.
  [[54347, 54348, 54349], (s) => { const e0 = effectOf(s, 0), e1 = effectOf(s, 1); e1.effect = e0.effect; e1.aura = e0.aura; e1.target = e0.target; e0.misc = 3; e1.misc = 12; }],
  // SIC l.1072–1075: Magic Absorption: SpellLevel 0.
  [[29441, 29444], (s) => { if (s.cast) s.cast.spellLevel = 0; }],
  // SIC l.1131–1134: Arcane Blast's debuff: SPELL_ATTR0_NO_IMMUNITIES 0x20000000 (SD l.399).
  [[36032], (s) => { s.attributes = (s.attributes | 0x20000000) >>> 0; }],
  // SIC l.1172–1175: Sweeping Strikes: SPELL_ATTR0_NOT_SHAPESHIFTED 0x00010000 (SD l.386).
  [[12328], (s) => { s.attributes = (s.attributes | 0x00010000) >>> 0; }],
  // SIC l.1178–1182: Damage Shield: SPELL_DAMAGE_CLASS_MAGIC, SpellLevel 0.
  [[59653], (s) => magicLevel0(s, false)],
  // SIC l.1184–1187: Retaliation, Shield Wall, Recklessness; l.4646–4649: Presence of Mind.
  [[20230, 871, 1719, 12043], (s) => setAttrEx(s, 6, ATTR6_NO_CATEGORY_COOLDOWN_MODS)],
  // SIC l.1284–1288: Feral Charge (Cat): effect 1's radius EFFECT_RADIUS_3_YARDS 15 (SpellMgr.h l.416).
  [[49376], (s) => { effectOf(s, 1).radius = radiusOf(15); setAttrEx(s, 3, ATTR3_SUPPRESS_TARGET_PROCS); }],
  // SIC l.2983–2986: Mutated Transformation: SPELL_ATTR2_CANT_CRIT 0x20000000 (SD l.473).
  [[70402, 72511, 72512, 72513], (s) => setAttrEx(s, 2, 0x20000000)],
  // SIC l.3868–3877: Strangulate, Silence, Bash: SPELL_ATTR7_CAN_CAUSE_INTERRUPT 0x00000800 (SD l.640).
  [[47476, 15487, 5211, 6798, 8983], (s) => setAttrEx(s, 7, 0x00000800)],
  // SIC l.4104–4109: Rapture's energizes.
  [[63652, 63653, 63654, 63655], (s) => { setAttrEx(s, 1, ATTR1_NO_THREAT); setAttrEx(s, 2, ATTR2_IGNORE_LINE_OF_SIGHT); setAttrEx(s, 3, ATTR3_SUPPRESS_TARGET_PROCS); }],
  // SIC l.4357–4360: Seed of Corruption's detonation.
  [[27285, 47833, 47834], (s) => setAttrEx(s, 1, ATTR1_NO_REFLECTION)],
  // SIC l.4375–4378: Honor Among Thieves.
  [[51698, 51700, 51701], (s) => setAttrEx(s, 3, ATTR3_DOT_STACKING_RULE)],
  // SIC l.4502–4505: Commanding Shout; l.4556–4559: Ancestral Awakening's search; l.4574–4577: Replenishment.
  [[469, 47439, 47440, 52759, 57669], (s) => setAttrEx(s, 2, ATTR2_IGNORE_LINE_OF_SIGHT)],
  // SIC l.4775–4778: Siphon Life's heal.
  [[63106], (s) => setAttrEx(s, 3, ATTR3_SUPPRESS_CASTER_PROCS)],
  // SIC l.4892–4896: Charge's stun: SPELL_ATTR0_NO_ACTIVE_DEFENSE 0x00200000 (SD l.391).
  [[7922], (s) => { s.attributes = (s.attributes | 0x00200000) >>> 0; }],
  // SIC l.4931–4945: Intercept and its hit: without SPELL_ATTR0_IS_ABILITY 0x10, NOT_SHAPESHIFTED 0x10000 and DO_NOT_SHEATH 0x40000, with
  // ALLOW_ITEM_SPELL_IN_PVP 0x2000 (SD l.374–388); the hit with SPELL_ATTR7_NO_ATTACK_DODGE 0x00800000 and NO_ATTACK_PARRY 0x01000000 (SD
  // l.652–653) and SpellLevel 0.
  [[20252, 20253], (s) => { s.attributes = ((s.attributes & ~0x50010) | 0x2000) >>> 0; }],
  [[20253], (s) => { setAttrEx(s, 7, 0x01800000); if (s.cast) s.cast.spellLevel = 0; }],
  // SIC l.5167–5175: Bestial Wrath, The Beast Within: SPELL_ATTR2_NO_SCHOOL_IMMUNITIES 0x04000000 (SD l.470).
  [[19574, 34471], (s) => setAttrEx(s, 2, 0x04000000)],
  // SIC l.5190–5194: Judgements of the Wise' energize: SPELLFAMILY_PALADIN 10, family flags 0x200, 0, 0.
  [[31930], (s) => { s.family = 10; s.familyFlags = [0x200, 0, 0]; }],
];
// Both stores take them: a module spell is a spell AzerothCore corrects like any other.
for (const store of [spells, moduleSpells]) for (const [ids, fix] of CORRECTIONS) for (const id of ids) if (store[id]) fix(store[id]!);
/** SIC l.5248–5329, for every spell (the loop below; the spell groups' and the providers' records take it too, stage S5a1). */
function applyGeneralFixes(id: string, s: SpellOut): void {
  for (const e of s.effects) {
    // SIC l.5258–5270: a charge or jump without speed and family moves at SPEED_CHARGE 42 (MotionMaster.h l.136).
    if ([96, 149, 41, 42, 138].includes(e.effect) && s.cast && !s.cast.speed && !s.family) s.cast.speed = 42;
    if (e.effect === 94) e.target = 1; // SIC l.5272–5276: SPELL_EFFECT_SELF_RESURRECT on TARGET_UNIT_CASTER
    // SIC l.5279–5294: a TARGET_DEST_TRAJ 89 effect's own trigger takes the spell's range: not built. Typhoon 61384's effect there is a DUMMY
    // without one (its cone 53227 is effect 1's, at no trajectory): nothing to correct.
    if ((e.target === 89 || e.targetB === 89) && e.trigger) throw new Error(`spell ${id}: SIC l.5279–5294 (the trajectory's trigger range) is not built`);
  }
  if (activeIcon.get(Number(id)) === 2158) s.attributes = (s.attributes | 0x40) >>> 0; // SIC l.5296–5299: flight forms are passive (SD l.376)
  // SIC l.5301–5322 by family: Seals of the Pure on Seal of Righteousness; Icy Touch's family flag 0x40; Aimed Shot.
  if (s.family === 10 && s.icon === 25 && s.attributes & 0x40) orClassMask(s, 0, 1, 0x20000000);
  if (s.family === 15 && s.icon === 2721 && s.familyFlags[0] & 0x2) s.familyFlags[0] = (s.familyFlags[0] | 0x40) >>> 0;
  if (s.family === 9 && s.familyFlags[0] & 0x00020000) { setAttrEx(s, 6, ATTR6_NO_CATEGORY_COOLDOWN_MODS); if (s.cast) s.cast.recovery = 10000; }
  // SIC l.5324–5328: Recklessness, Shield Wall, Retaliation (only cast spells carry a category).
  if (s.cast?.category === 132 && s.family === 4) setAttrEx(s, 6, ATTR6_NO_CATEGORY_COOLDOWN_MODS);
  // An effect a fix made but left without an Effect gives its base points back to valueOnly (effectOf took them).
  for (const e of s.effects) if (e.effect === 0 && (e.points || e.dieSides || e.perLevel))
    s.valueOnly = [...(s.valueOnly ?? []), { i: e.i, points: e.points, dieSides: e.dieSides, perLevel: e.perLevel }].sort((a, b) => a.i - b.i);
  s.effects = s.effects.filter((e) => e.effect !== 0);
}
for (const [id, s] of [...Object.entries(spells), ...Object.entries(moduleSpells)]) applyGeneralFixes(id, s);
// The closure above read Spell.dbc before the corrections: no correction may add a trigger it did not follow.
for (const [id, s] of Object.entries(spells)) for (const e of s.effects) {
  const triggers = e.trigger && ((TRIGGER_AURA_EFFECTS.has(e.effect) && [42, 23, 231, 227, 109].includes(e.aura)) || [64, 32, 142, 148].includes(e.effect));
  if (triggers && !spells[e.trigger] && spellDbc.row(e.trigger) !== undefined) throw new Error(`spell ${id}: a correction makes it trigger ${e.trigger}, which the closure did not export`);
}
/**
 * A spell's record as AzerothCore holds it after SpellInfoCorrections (CORRECTIONS, then the general fixes), in a store of its own and
 * without cast fields: what the spell groups' guess (S5a1 Task 1) and the provider table (Task 4) read. Undefined outside Spell.dbc.
 */
const correctedStore: Record<number, SpellOut> = {};
const corrected = (id: number): SpellOut | undefined => {
  if (correctedStore[id]) return correctedStore[id];
  const s = dbcRecord(id, false);
  if (!s) return undefined;
  for (const [ids, fix] of CORRECTIONS) if (ids.includes(id)) fix(s);
  applyGeneralFixes(String(id), s);
  return (correctedStore[id] = s);
};
// Every spell SpellInfoCorrections.cpp names in an ApplySpellFix (SIC l.24; comments stripped): a spell the groups or the providers read
// whose fix CORRECTIONS lacks would be read uncorrected, an error.
const SIC_IDS: ReadonlySet<number> = (() => {
  const text = readFileSync(".pb-build/src/server/game/Spells/SpellInfoCorrections.cpp", "utf8").replace(/\/\/[^\n]*/g, "");
  const out = new Set<number>();
  for (const m of text.matchAll(/ApplySpellFix\(\{([^}]*)\}/g)) for (const n of m[1]!.match(/\d+/g) ?? []) out.add(Number(n));
  return out;
})();
const CORRECTED_IDS: ReadonlySet<number> = new Set(CORRECTIONS.flatMap(([ids]) => ids));
const assertCorrected = (id: number, why: string): void => {
  if (SIC_IDS.has(id) && !CORRECTED_IDS.has(id)) throw new Error(`spell ${id} (${why}): SpellInfoCorrections.cpp fixes it, CORRECTIONS lacks the fix`);
};

// ---- spell groups and their stack rules (stage S5a1: SpellMgr::LoadSpellGroups SM l.1712–1791, LoadSpellGroupStackRules l.1793–1968) ----
// The rows as LoadSpellGroups keeps them: a positive id is a first-rank spell, a negative one a nested group. A group id in the core range
// (3 … 1000, SM l.1735–1739, SMH l.335, l.350) is skipped; a nested group no row has, a spell SpellInfo lacks (Spell.dbc and spell_dbc)
// and a spell above its chain's first rank are dropped (SM l.1748–1773). The database holds the updates 2026_02_25_14 and 2026_10_26_00
// (its `updates` table, checked 2 Dec 2026).
const spellDbcIds = new Set(query("SELECT ID FROM spell_dbc").map(([id]) => Number(id)));
const spellGroups: Record<number, number[]> = {};
{
  const raw = query("SELECT id, spell_id FROM spell_group ORDER BY id, spell_id").map(([id, spell]) => [Number(id), Number(spell)] as const)
    .filter(([id]) => !(id <= 1000 && id >= 3));
  const ids = new Set(raw.map(([id]) => id));
  for (const [id, spell] of raw) {
    if (spell < 0 ? !ids.has(-spell) : (spellDbc.row(spell) === undefined && !spellDbcIds.has(spell)) || (chainOfSpell.get(spell)?.indexOf(spell) ?? 0) > 0) continue;
    (spellGroups[id] ??= []).push(spell);
  }
}
const spellGroupRules: Record<number, number> = {};
for (const [id, rule] of query("SELECT group_id, stack_rule FROM spell_group_stack_rules")) {
  // SM l.1818–1830: a rule beyond SPELL_GROUP_STACK_RULE_MAX 5 (SMH l.367) or a group without spells is skipped (logged).
  if (Number(rule) >= 5 || Number(rule) < 0 || !spellGroups[Number(id)]) continue;
  spellGroupRules[Number(id)] = Number(rule);
}
/** GetSetOfSpellsInSpellGroup (SM l.750–774). */
const groupSpells = (group: number, used = new Set<number>()): Set<number> => {
  const out = new Set<number>();
  if (used.has(group)) return out;
  used.add(group);
  for (const x of spellGroups[group] ?? []) if (x < 0) for (const s of groupSpells(-x, used)) out.add(s); else out.add(x);
  return out;
};
const IS_AURA_EFFECT = new Set([6, 27, 35, 65, 119, 128, 129, 143]); // SpellEffectInfo::IsAura (SI l.363–366, l.378–407)
/** A rule-3 member's aura effects as (ApplyAuraName, MiscValue), from its corrected record (AssertSpellInfo, SM l.1864, l.1940). */
const auraEffectsOf = (id: number, group: number): [number, number][] => {
  assertCorrected(id, `a member of same-effect group ${group}`);
  const s = corrected(id);
  if (!s) throw new Error(`spell_group ${group}: member ${id} is not in Spell.dbc (a spell_dbc member's effects are not read: not built)`);
  return s.effects.filter((e) => IS_AURA_EFFECT.has(e.effect) && e.aura).map((e) => [e.aura, e.misc]);
};
// SM l.1847–1966: each rule-3 group's aura types (the most frequent aura among its spells' effects; the haste subgroup counts as its first,
// l.1857–1885, and gives all three, l.1901–1911) and the (aura, misc) pairs at least two of its spells carry over their rank chains from the
// listed rank on (GetNextRankSpell, l.1940–1963).
const HASTE_SUBGROUP = [138, 192, 140]; // SPELL_AURA_MOD_MELEE_HASTE, _MOD_MELEE_RANGED_HASTE, _MOD_RANGED_HASTE (SAD)
const sameEffectAuras: Record<number, number[]> = {}, sameEffectSharedMisc: Record<number, [number, number][]> = {};
/**
 * The rule-3 groups whose guess ties, with each candidate's shared (aura, misc) pairs: stacking.ts resolves an effect's group under every
 * candidate and accepts only one answer (Fable, 5 Dec 2026).
 */
const sameEffectTies: Record<number, Record<number, [number, number][]>> = {};
/** mSpellSameEffectSharedMisc's pairs of a group whose aura types are `auras` (SM l.1940–1963). */
const sharedPairs = (g: number, members: number[], auras: number[]): [number, number][] => {
  const pairs = new Map<string, number>();
  for (const id of members) {
    const chain = chainOfSpell.get(id) ?? [id], seen = new Set<string>();
    for (const rank of chain.slice(chain.indexOf(id))) {
      if (rank !== id && spellDbc.row(rank) === undefined) throw new Error(`spell group ${g}: rank ${rank} of ${id} is not in Spell.dbc (not built)`);
      for (const [aura, misc] of auraEffectsOf(rank, g)) if (auras.includes(aura)) seen.add(`${aura}/${misc}`);
    }
    for (const k of seen) pairs.set(k, (pairs.get(k) ?? 0) + 1);
  }
  return [...pairs].filter(([, n]) => n >= 2).map(([k]) => k.split("/").map(Number) as [number, number]);
};
const aurasOf = (winner: number): number[] => winner === HASTE_SUBGROUP[0] ? [...HASTE_SUBGROUP] : [winner];
for (const [group, rule] of Object.entries(spellGroupRules)) {
  if (rule !== 3) continue;
  const g = Number(group), members = [...groupSpells(g)].sort((a, b) => a - b);
  const count = new Map<number, number>();
  for (const id of members) for (const [aura] of auraEffectsOf(id, g)) { const a = HASTE_SUBGROUP.includes(aura) ? HASTE_SUBGROUP[0]! : aura; count.set(a, (count.get(a) ?? 0) + 1); }
  if (!count.size) throw new Error(`spell group ${g}: no aura effect among its spells (SM l.1890–1899 would guess aura 0)`);
  const top = Math.max(...count.values());
  const winners = [...count].filter(([, n]) => n === top).map(([a]) => a).sort((a, b) => a - b);
  // An unordered multiset's iteration decides a tie in AzerothCore (SM l.1890–1899): the standard library's hash order, not the data. The
  // group keeps every candidate, never a guess (group 1016 Faerie Fire: 770 and 16857 each carry MOD_RESISTANCE_PCT 101 and
  // MOD_ATTACKER_SPELL_HIT_CHANCE 186).
  if (winners.length !== 1) { sameEffectTies[g] = Object.fromEntries(winners.map((w) => [w, sharedPairs(g, members, aurasOf(w))])); continue; }
  sameEffectAuras[g] = aurasOf(winners[0]!);
  sameEffectSharedMisc[g] = sharedPairs(g, members, sameEffectAuras[g]!);
}

// ---- raid buffs and boss debuffs: the providers (stage S5a1 Task 4, docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md "How") ----
// Per spec: its known trainer spells, talents and glyphs, its self buffs and their form's passives (FORM_PASSIVES); of each, a
// TRIGGER_SPELL 64 effect's spell (Moonkin Form → Moonkin Aura), a PROC_TRIGGER_SPELL 42 aura's or a DUMMY's at an enemy with a trigger
// (Heart of the Crusader after SIC l.4946–4970) (a proc), and spell_linked_spell's aura links (type 2, SPELL_LINK_AURA). Each is classified
// by its effects as AzerothCore holds them after SpellInfoCorrections (`corrected`). Hand-named only what no effect shows
// (providers.ts HAND_PROVIDERS). What S5a does not build is listed (notBuilt), never dropped; S5b's spells are deferred.
const linked = new Map<number, number[]>();
for (const [trigger, effect] of query("SELECT spell_trigger, spell_effect FROM spell_linked_spell WHERE type = 2")) {
  // A negative effect removes an aura (SpellMgr::LoadSpellLinked): not a provision.
  if (Number(trigger) > 0 && Number(effect) > 0) linked.set(Number(trigger), [...(linked.get(Number(trigger)) ?? []), Number(effect)]);
}
const durationMs = (id: number): number => { const row = spellDbc.row(id)!; const d = durations.row(spellDbc.u32(row, 40)); return d === undefined ? -1 : durations.i32(d, 1); };
const formOf = (key: string): number => SPECS[key]!.self.flatMap((id) => corrected(id)?.effects ?? []).find((e) => e.aura === 36)?.misc ?? 0;
// SpellShapeshiftForm.dbc flags1 (field 19), as the `forms` export below reads it; the one CheckShapeshift (spells/shapeshift.ts).
const shapeshiftDbc = dbc("SpellShapeshiftForm.dbc");
const formFlags = (form: number): number => { if (!form) return 0; const r = shapeshiftDbc.row(form); if (r === undefined) throw new Error(`form ${form}: no SpellShapeshiftForm row`); return shapeshiftDbc.u32(r, 19); };
const castableIn = (t: SpellOut, form: number): boolean => checkShapeshiftWith(t, form, formFlags(form)) === null;
// A totem: SPELL_EFFECT_SUMMON into a totem slot (SummonProperties.dbc field 4 Slot, DBCStructure.h SummonPropertiesEntry; SUMMON_SLOT_TOTEM
// 1–4, SharedDefines.h).
const summonProperties = dbc("SummonProperties.dbc");
const isTotem = (t: SpellOut): boolean => t.effects.some((e) => { if (e.effect !== SUMMON) return false; const r = summonProperties.row(e.miscB); if (r === undefined) return false; const slot = summonProperties.u32(r, 4); return slot >= 1 && slot <= 4; });
const PASSIVE_ATTR = 0x40;
// Spell group 1010 (Blessings, rule 2: one per paladin and member), by first rank.
const BLESSINGS = groupSpells(1010);
const firstOf = (id: number): number => chainOfSpell.get(id)?.[0] ?? id;
const specificOfRecord = (id: number, t: SpellOut): number => spellSpecificOf({ id, firstRank: firstOf(id), family: t.family, familyFlags: t.familyFlags, dispel: t.dispel, auraInterruptFlags: t.auraInterruptFlags ?? 0, attributesEx: t.attributesEx, effects: t.effects });
const providers: Record<string, Provision[]> = {}, deferred: Record<string, ProvisionNote[]> = {}, notBuilt: Record<string, ProvisionNote[]> = {};
const choices: Record<string, ProvisionChoice[]> = {};
for (const [key, s] of Object.entries(specs)) {
  const cls = key.split(":")[0]!, form = formOf(key);
  const out: Provision[] = [], later: ProvisionNote[] = [], unbuilt: ProvisionNote[] = [];
  const add = (p: Provision) => { if (!out.some((x) => x.spell === p.spell && x.kind === p.kind)) out.push(p); };
  const note = (list: ProvisionNote[], n: ProvisionNote) => { if (!list.some((x) => x.spell === n.spell)) list.push(n); };
  const choiceOf = (kind: string): ProvisionChoice => {
    const list = choices[key] ??= [];
    let c = list.find((x) => x.specific === kind);
    if (!c) list.push(c = { specific: kind, spells: [], chosen: CHOICE_DEFAULTS[cls]?.[kind] ?? null });
    return c;
  };
  type Source = Provision["source"];
  const has: [number, Source][] = [
    ...(s.known ?? []).map((id): [number, Source] => [id, "trainer"]), ...s.talents.map((id): [number, Source] => [id, "talent"]),
    ...s.glyphs.map((id): [number, Source] => [id, "glyph"]), ...SPECS[key]!.self.map((id): [number, Source] => [id, "form"]),
    ...(FORM_PASSIVES[form]?.spells ?? []).map((id): [number, Source] => [id, "form"])];
  for (const [via, source] of has) {
    const r = corrected(via);
    if (!r) continue;
    const followed: [number, Source][] = [[via, source]];
    // A proc is followed only from what the member holds (talents, glyphs, its self buffs and form): a known trainer spell's proc aura
    // exists only while that spell is up (Frost Armor's Chilled while the mage wears Molten Armor: none).
    for (const e of r.effects) if (e.trigger && (e.effect === 64 || (source !== "trainer" && e.effect === 6 && (e.aura === 42 || (e.aura === 4 && e.target === ENEMY_TARGET))))) followed.push([e.trigger, e.effect === 64 ? source : "proc"]);
    for (const l of linked.get(via) ?? []) followed.push([l, "linked"]);
    for (const [id, how] of followed) {
      // S5b's spells are listed as deferred whatever their effects (Focus Magic's single target, Hunter's Mark's aura type).
      if (DEFERRED[id]) { note(later, { spell: id, via, why: DEFERRED[id]! }); continue; }
      const t = corrected(id);
      if (!t) continue;
      if (how === "trainer" && isTotem(t)) { note(unbuilt, { spell: id, via, why: "a totem (SPELL_EFFECT_SUMMON into a totem slot: its aura is the totem's): a model member's not built (a runner casts its kit's, src/engine/totems.ts)" }); continue; }
      const passive = (t.attributes & PASSIVE_ATTR) !== 0, duration = passive ? -1 : durationMs(id);
      const areaEffects = t.effects.filter((e) => (e.effect === 65 || e.effect === 35) && BUFF_AURAS.has(e.aura));
      const auraEffects = t.effects.filter((e) => e.effect === 6);
      // An effect's targets are those of its TargetA and its TargetB: Spell::SelectSpellTargets (Spell.cpp l.889–890) selects both. Only an
      // effect with neither falls to its type's implicit target, the explicit target or the caster (SelectEffectTypeImplicitTargets,
      // l.2077–2133). Horn of Winter's agility after SIC l.846–851 has TargetA 0 but keeps TargetB 56 (TARGET_UNIT_CASTER_AREA_RAID), so it
      // reaches the raid as the strength does (the reference server, tests/fixtures/spells/valdris-buffs.json "horn": +155 agility).
      const targetsOf = (e: { target: number; targetB: number }) => [e.target, e.targetB].filter((t) => t !== 0);
      const reaching = auraEffects.filter((e) => targetsOf(e).length > 0);
      const allyRaid = reaching.length > 0 && reaching.every((e) => targetsOf(e).some((t) => RAID_TARGETS.has(t)));
      const allyParty = reaching.length > 0 && reaching.every((e) => targetsOf(e).some((t) => PARTY_TARGETS.has(t)));
      const allyBuff = (allyRaid || allyParty) && reaching.some((e) => BUFF_AURAS.has(e.aura) || e.aura === PERIODIC_ENERGIZE);
      // A proc's raid or party buff (Replenishment and the like): seconds long, proc-driven: not built.
      if (how === "proc" && (areaEffects.length || allyBuff)) { note(unbuilt, { spell: id, via, why: `a proc's raid or party buff (${duration} ms): not built` }); continue; }
      // An area aura: a passive, a form's, a linked one, or a self-cast one of infinite duration (Devotion Aura, Trueshot Aura).
      if (areaEffects.length) {
        if (!(passive || how !== "trainer" || duration === -1)) { note(unbuilt, { spell: id, via, why: `an area aura of finite duration (${duration} ms) from a cast: not built` }); continue; }
        const reach = areaEffects.every((e) => e.effect === 65) ? "raid" : areaEffects.every((e) => e.effect === 35) ? "party" : null;
        if (!reach) throw new Error(`${key}: area aura ${id} mixes party and raid effects: not built`);
        add({ spell: id, via, kind: "area", reach, effects: areaEffects.map((e) => ({ i: e.i, radius: e.radius })), duration, source: how });
        continue;
      }
      // A cast buff: every aura effect at the raid or party around the caster, a buff aura among them, lasting CAST_BUFF_MIN_MS or more.
      if (allyBuff && how === "trainer" && (duration === -1 || duration >= CAST_BUFF_MIN_MS)) {
        add({ spell: id, via, kind: "cast", reach: allyRaid ? "raid" : "party", effects: reaching.map((e) => ({ i: e.i, radius: e.radius })), duration, source: how });
        continue;
      }
      // A blessing: a member of spell group 1010 by its first rank. A Greater Blessing (TARGET_UNIT_TARGET_AREA_RAID_CLASS 61) reaches the
      // target's class in the raid (TARGET_CHECK_RAID_CLASS, Spell.cpp l.9432–9434); a small one (TARGET_UNIT_TARGET_ALLY 21) one member,
      // the override (S5a3) [Fable, 2 Dec 2026].
      if ((how === "trainer" || how === "talent") && auraEffects.length && BLESSINGS.has(firstOf(id))) {
        const single = auraEffects.every((e) => e.target === SINGLE_ALLY_TARGET);
        if (!single && !auraEffects.every((e) => e.target === BLESSING_TARGET)) throw new Error(`${key}: blessing ${id} at targets ${auraEffects.map((e) => e.target).join(", ")}: not built`);
        add({ spell: id, via, kind: "blessing", reach: "raid", effects: auraEffects.map((e) => ({ i: e.i, radius: e.radius })), duration, source: how, ...(single ? { single: true as const } : {}) });
        continue;
      }
      // A debuff: an APPLY_AURA at the enemy with a harmful debuff aura, and nothing that deals or heals; castable in the member's form.
      const harmful = auraEffects.filter((e) => e.target === ENEMY_TARGET && DEBUFF_AURAS[e.aura] !== undefined && (e.points !== 0 || e.aura === 186) && Math.sign(e.points || 1) === DEBUFF_AURAS[e.aura]);
      // [I] Crowd control (a control aura: Mind Control, Banish, Cyclone, Enslave Demon) is no fight-long boss debuff.
      const damages = t.effects.some((e) => DAMAGE_EFFECTS.has(e.effect) || DAMAGE_AURAS.has(e.aura) || CONTROL_AURAS.has(e.aura));
      if (harmful.length && !damages && (how === "proc" || castableIn(t, form))) {
        const specific = specificOfRecord(id, t);
        // One curse or sting per caster (SI l.1447–1466): a choice, never a provision, until S5b.
        if (specific === SPELL_SPECIFIC.CURSE || specific === SPELL_SPECIFIC.STING) {
          const c = choiceOf(specific === SPELL_SPECIFIC.CURSE ? "curse" : "sting");
          if (!c.spells.includes(id)) c.spells.push(id);
          continue;
        }
        add({ spell: id, via, kind: "debuff", reach: "enemy", effects: harmful.map((e) => ({ i: e.i, radius: 0 })), duration, source: how });
        continue;
      }
      // [I] A debuff on an area of enemies (Demoralizing Roar, Thunder Clap: an enemy area target, not TARGET_UNIT_TARGET_ENEMY 6): not built.
      const areaHarmful = auraEffects.some((e) => e.target !== ENEMY_TARGET && e.target !== 1 && DEBUFF_AURAS[e.aura] !== undefined && e.points !== 0 && Math.sign(e.points) === DEBUFF_AURAS[e.aura]);
      if (areaHarmful && !damages && how === "trainer" && castableIn(t, form)) note(unbuilt, { spell: id, via, why: "a debuff on an area of enemies: not built" });
    }
  }
  // SpellSpecific per caster among the area auras (SI l.1447–1466): a paladin's aura, a hunter's aspect: one, the choice's default (the
  // hunter's is his self aspect, no provision); the others are the choice's alternatives.
  for (const [kind, specific] of [["aura", SPELL_SPECIFIC.AURA], ["aspect", SPELL_SPECIFIC.ASPECT]] as const) {
    const list = out.filter((p) => p.kind === "area" && specificOfRecord(p.spell, corrected(p.spell)!) === specific);
    if (!list.length) continue;
    const c = choiceOf(kind);
    for (const p of list) if (!c.spells.includes(p.spell)) c.spells.push(p.spell);
    for (const p of list) if (p.spell !== c.chosen) out.splice(out.indexOf(p), 1);
  }
  // A hand provider by its spec keys (S5b Task 29: the felhunter's Fel Intelligence), else by the talent it comes from.
  for (const h of HAND_PROVIDERS) if (h.keys ? h.keys.includes(key) : s.talents.includes(h.via)) {
    // Improved Devotion Aura's needs the caster's Devotion Aura (its CheckAreaTarget): only with Devotion as the paladin's chosen aura.
    // Sanctified Retribution's needs any of his auras (an array: any of them).
    const required = h.requires === undefined ? null : typeof h.requires === "number" ? [h.requires] : h.requires;
    if (required && !out.some((p) => required.includes(firstOf(p.spell)))) { note(unbuilt, { spell: h.spell, via: h.via, why: `needs aura ${required.join(" or ")} from the same paladin, which the raid's choice does not hold` }); continue; }
    add({ ...h, effects: h.effects.map((e) => ({ ...e })) });
  }
  providers[key] = out;
  deferred[key] = later;
  notBuilt[key] = unbuilt;
}
// The provider spells' records, corrected as the others: a new one without cast fields (the runner's casts are S5a3's and S5a4's), named.
{
  const added = [...new Set(Object.values(providers).flat().map((p) => p.spell))].filter((id) => !spells[id]);
  for (const id of added) assertCorrected(id, "a provider spell");
  const named = new Map((await records.records("enGB", added)).map((r) => [r.id, { name: r.name, rank: r.rank ?? "" }]));
  for (const id of added) {
    // A per-level part needs the spell's levels (castAmounts SI l.418–427): such a provider gets its cast fields (S5a3: Battle Shout 47436).
    const bare = dbcRecord(id, false);
    const s = bare && (bare.effects as { perLevel?: number }[]).some((e) => e.perLevel) ? dbcRecord(id, true) : bare;
    if (!s) throw new Error(`provider spell ${id} is not in Spell.dbc (a spell_dbc provider is not built)`);
    for (const [ids, fix] of CORRECTIONS) if (ids.includes(id)) fix(s);
    applyGeneralFixes(String(id), s);
    for (const e of s.effects) if (e.trigger && !spells[e.trigger] && spellDbc.row(e.trigger) !== undefined && ((TRIGGER_AURA_EFFECTS.has(e.effect) && [42, 23, 231, 227].includes(e.aura)) || [64, 32, 142, 148].includes(e.effect)))
      throw new Error(`provider spell ${id} triggers ${e.trigger}, which is not exported: not built`);
    s.name = named.get(id)?.name ?? ""; s.rank = named.get(id)?.rank ?? "";
    spells[id] = s;
  }
  // A debuff provision's spell gets its cast fields (S5a4): the raid's debuffs are applied through the runner's applyAura with the
  // provider as caster (raidBuffs.ts keepDebuff), which reads the spell's duration, stack amount and attributes. The fields come from the
  // same corrected record; a record exported before without them (a talent's or a known spell's: Faerie Fire 770) keeps its other fields.
  for (const id of new Set(Object.values(providers).flat().filter((p) => p.kind === "debuff").map((p) => p.spell))) {
    if (spells[id]!.cast) continue;
    const s = dbcRecord(id, true)!;
    for (const [ids, fix] of CORRECTIONS) if (ids.includes(id)) fix(s);
    applyGeneralFixes(String(id), s);
    spells[id]!.cast = s.cast!;
  }
}
// The boss modules' casts (src/engine/bosses/casts.ts: MODULE_CASTS, MODULE_INSTANTS for the school lock's check, and the bots' crowd
// controls CROWD_CONTROL_CASTS for a silence on their caster) as
// EffectInterruptCast reads the cast it ends (SE l.3953–3958) and CheckCast the lock (S l.5913): the name
// (field 136, enGB), SchoolMask 225, PreventionType 214, InterruptFlags 31, ChannelInterruptFlags 33. SpellInfoCorrections names
// one of them: SIC l.2812–2831, Blood Nova 72378's effect 0 radius 100 yd (not exported); none touches these fields. Dispel (field 2):
// the dispel type a healer's cleanse reads (Remove Curse, S3a2). Attributes (field 4) and each effect's Effect, EffectApplyAuraName and
// EffectImplicitTargetA/B (fields 71, 95, 86, 89 + i): SpellInfo::IsPositive's reads (procs.ts isPositiveSpell), which a healer's
// HasAuraToDispel asks of a bot's crowd control on a raid player charmed when it landed (healTarget.ts positiveOn; charmed runners, Fable
// 7 Dec 2026). SpellInfoCorrections touches none of CROWD_CONTROL_CASTS (read 7 Dec 2026). AttributesEx to AttributesEx7 (fields 5–11):
// Spell::CheckCasterAuras' reads of a module's cast (S l.7144–7216: SPELL_ATTR6_NOT_AN_ATTACK, SPELL_ATTR1_IMMUNITY_PURGES_EFFECT,
// SPELL_ATTR5_ALLOW_WHILE_STUNNED, _CONFUSED, _FLEEING; creature.ts moduleCastRefusal; the crowd control on the cultists, 17 Dec 2026).
// SpellInfoCorrections touches none of MODULE_INSTANTS' cultist spells nor the cultists' casts (read 17 Dec 2026).
const moduleCasts = moduleCastRecords(spellDbc);
// The boss modules' creatures (src/engine/bosses/entries.ts) and their other difficulties' entries (creature_template
// difficulty_entry_1–3, by Difficulty RAID_DIFFICULTY_10MAN_NORMAL 0 … 25MAN_HEROIC 3; Creature::InitEntry takes the difficulty's
// template, whose CreatureImmunitiesId LoadTemplateImmunities applies, CR l.700, l.2271–2305), each with its creature_immunities row (SpellMgr::LoadCreatureImmunities SM l.65–106: MechanicsMask is a
// bitset of MAX_MECHANIC, bit i mechanic i; Effects and Auras comma lists; no row: no template immunity), and its type
// (Creature::IsImmunedToSpellEffect reads CREATURE_TYPE_MECHANICAL, CR l.2347).
const creatureEntries: Record<number, [number, number, number, number]> = {};
const creatureImmunities: Record<number, { type: number; school: number; dispel: number; mechanic: number; effects: number[]; auras: number[]; immuneAoE: boolean; immuneChain: boolean }> = {};
{
  const templates = new Map(query("SELECT entry, type, CreatureImmunitiesId, difficulty_entry_1, difficulty_entry_2, difficulty_entry_3 FROM creature_template").map((r) => [Number(r[0]), r.map(Number)]));
  const rows = new Map(query("SELECT ID, SchoolMask, DispelTypeMask, MechanicsMask, Effects, Auras, ImmuneAoE, ImmuneChain FROM creature_immunities").map((r) => [Number(r[0]), r]));
  const list = (text: string | undefined): number[] => (text && text !== "NULL" ? text.split(",").filter((x) => x.trim()).map(Number) : []);
  for (const entry of [...MODULE_ENTRIES, ...REFERENCE_ENTRIES]) {
    const t = templates.get(entry);
    if (!t) throw new Error(`creature ${entry} (bosses/entries.ts) is not in creature_template`);
    // Creature::InitEntry (CR l.491–515): the spawn mode's difficulty_entry, else for a raid heroic the normal of its size, else the
    // one below: 10N the entry, 25N difficulty_entry_1, 10H difficulty_entry_2 or 10N, 25H difficulty_entry_3 or 25N.
    const n25 = t[3]! || entry;
    creatureEntries[entry] = [entry, n25, t[4]! || entry, t[5]! || n25];
    for (const e of creatureEntries[entry]) {
      const te = templates.get(e);
      if (!te) throw new Error(`creature ${e} (a difficulty of ${entry}) is not in creature_template`);
      const r = te[2] ? rows.get(te[2]) : undefined;
      if (te[2] && !r) throw new Error(`creature ${e}: its CreatureImmunitiesId ${te[2]} has no creature_immunities row`);
      // MechanicsMask is a uint64; the masks here stay below 2^53, so a Number holds them exactly.
      if (r && BigInt(r[3]!) > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`creature_immunities ${te[2]}: a MechanicsMask above 2^53 is not built`);
      creatureImmunities[e] = { type: te[1]!, school: r ? Number(r[1]) : 0, dispel: r ? Number(r[2]) : 0, mechanic: r ? Number(r[3]) : 0, effects: list(r?.[4]), auras: list(r?.[5]),
        immuneAoE: r?.[6] === "1", immuneChain: r?.[7] === "1" };
    }
  }
}
// The same entries' combat data for the melee code (boss.ts CreatureCombat, data.ts creatureCombatOf), per difficulty entry
// (Creature::InitEntry takes the difficulty's template, CR l.491–515):
// - worldBoss: type_flags & CREATURE_TYPE_FLAG_BOSS_MOB 4 (Creature::isWorldBoss, Creature.h l.122–128);
// - armor: ceil(creature_classlevelstats.BaseArmor × ArmorModifier) for the creature's level and unit_class
//   (CreatureBaseStats::GenerateArmor CD l.327–330, Creature.cpp l.646–648); a creature whose minlevel and maxlevel differ
//   is an error (SelectLevel would roll its level);
// - boundingRadius: creature_model_info.BoundingRadius × creature_template_model.DisplayScale in float (Creature.cpp l.539,
//   l.3599), of the first valid model (lowest Idx with a display, CreatureTemplate::GetFirstValidModel CR l.142–149). The
//   server picks a creature's model at random by Probability (ObjectMgr::ChooseDisplayId); a creature whose models differ
//   in radius takes the first one's here: the Blood Beast 38508 (models 31107, 31163, 31164: 0.9, 0.85, 0.8; an open point).
// - mana: ceil(creature_classlevelstats.basemana × ManaModifier) (CreatureBaseStats::GenerateMana CD l.318–325; Creature::InitStatsForLevel
//   CR l.1540–1545: the maximum and the spawn's mana; S8a2 Task 15, Viper Sting's drain and Chimera Shot - Viper read it).
const creatureCombat: Record<number, { worldBoss: boolean; type: number; flagsExtra: number; armor: number; boundingRadius: number; mana: number }> = {};
{
  const f32 = Math.fround;
  const ids = [...new Set(Object.values(creatureEntries).flat())].join(",");
  const templates = new Map(query(`SELECT entry, type_flags, type, flags_extra, unit_class, ArmorModifier, minlevel, maxlevel, ManaModifier FROM creature_template WHERE entry IN (${ids})`)
    .map((r) => [Number(r[0]), r.map(Number)]));
  const models = new Map<number, number[]>();
  for (const r of query(`SELECT m.CreatureID, m.DisplayScale, i.BoundingRadius FROM creature_template_model m JOIN creature_model_info i ON i.DisplayID = m.CreatureDisplayID WHERE m.CreatureDisplayID <> 0 AND m.CreatureID IN (${ids}) ORDER BY m.CreatureID, m.Idx`))
    if (!models.has(Number(r[0]))) models.set(Number(r[0]), [Number(r[1]), Number(r[2])]);
  const armorRows = new Map(query("SELECT level, class, BaseArmor FROM creature_classlevelstats").map((r) => [`${r[0]}/${r[1]}`, Number(r[2])]));
  const manaRows = new Map(query("SELECT level, class, basemana FROM creature_classlevelstats").map((r) => [`${r[0]}/${r[1]}`, Number(r[2])]));
  for (const e of new Set(Object.values(creatureEntries).flat())) {
    const t = templates.get(e)!;
    const [, typeFlags, type, flagsExtra, unitClass, armorModifier, minLevel, maxLevel, manaModifier] = t as [number, number, number, number, number, number, number, number, number];
    if (minLevel !== maxLevel) throw new Error(`creature ${e}: minlevel ${minLevel} and maxlevel ${maxLevel} differ (a rolled level is not built)`);
    const baseArmor = armorRows.get(`${minLevel}/${unitClass}`);
    if (baseArmor === undefined) throw new Error(`creature ${e}: no creature_classlevelstats row for level ${minLevel}, class ${unitClass}`);
    const model = models.get(e);
    if (!model) throw new Error(`creature ${e}: no creature_template_model with a creature_model_info row`);
    creatureCombat[e] = { worldBoss: (typeFlags & 4) !== 0, type, flagsExtra, armor: Math.ceil(f32(baseArmor * f32(armorModifier))),
      boundingRadius: f32(f32(model[1]!) * f32(model[0]!)),
      // GenerateMana: 0 without BaseMana, else uint32(ceil(BaseMana × ModMana)) (a float product).
      mana: manaRows.get(`${minLevel}/${unitClass}`) ? Math.ceil(f32(manaRows.get(`${minLevel}/${unitClass}`)! * f32(manaModifier))) : 0 };
  }
}

// AzerothCore's coefficients and threat for every cast spell (U l.8650–8680: spell_bonus_data before the effect's
// BonusMultiplier; S l.5790–5845 and TM l.716–727: spell_threat's flatMod, pctMod and apPctMod). A spell without its
// own row takes its chain's first rank's (SM l.959–988).
const firstRankOf = (id: number): number | undefined => { const chain = chainOfSpell.get(id); return chain && chain[0] !== id ? chain[0] : undefined; };
const bonusRows = new Map(query("SELECT entry, direct_bonus, dot_bonus, ap_bonus, ap_dot_bonus FROM spell_bonus_data").map(([entry, ...v]) => [Number(entry), v.map(Number)]));
const threatRows = new Map(query("SELECT entry, flatMod, pctMod, apPctMod FROM spell_threat").map(([entry, ...v]) => [Number(entry), v.map(Number)]));
const spellBonus: Record<number, { direct: number; dot: number; ap: number; apDot: number }> = {};
const spellThreat: Record<number, { flat: number; pct: number; apPct: number }> = {};
for (const id of castIds) {
  const first = firstRankOf(id);
  const b = bonusRows.get(id) ?? (first !== undefined ? bonusRows.get(first) : undefined);
  if (b) spellBonus[id] = { direct: b[0]!, dot: b[1]!, ap: b[2]!, apDot: b[3]! };
  const t = threatRows.get(id) ?? (first !== undefined ? threatRows.get(first) : undefined);
  if (t) spellThreat[id] = { flat: t[0]!, pct: t[1]!, apPct: t[2]! };
}
// spell_proc (SM l.2047–2201) and spell_script_names (ObjectMgr::LoadSpellScriptNames, ObjectMgr.cpp l.6353–6403),
// by rank: a negative id is every rank of the chain it starts; a negative id that is not a first rank is skipped
// (SM l.2083–2090, ObjectMgr.cpp l.6391–6397).
const byRank = (id: number): number[] => {
  if (id > 0) return [id];
  const chain = chainOfSpell.get(-id);
  return !chain ? [-id] : chain[0] === -id ? chain : [];
};
const spellProc: Record<number, { schoolMask: number; family: number; familyMask: [number, number, number]; procFlags: number; spellTypeMask: number; spellPhaseMask: number;
  hitMask: number; attributes: number; disableEffects: number; ppm: number; chance: number; cooldown: number; charges: number }> = {};
for (const row of query("SELECT SpellId, SchoolMask, SpellFamilyName, SpellFamilyMask0, SpellFamilyMask1, SpellFamilyMask2, ProcFlags, SpellTypeMask, SpellPhaseMask, HitMask, AttributesMask, DisableEffectsMask, ProcsPerMinute, Chance, Cooldown, Charges FROM spell_proc")) {
  const n = row.map(Number);
  for (const id of byRank(n[0]!)) if (spells[id]) spellProc[id] = { schoolMask: n[1]!, family: n[2]!, familyMask: [n[3]! >>> 0, n[4]! >>> 0, n[5]! >>> 0], procFlags: n[6]!, spellTypeMask: n[7]!,
    spellPhaseMask: n[8]!, hitMask: n[9]!, attributes: n[10]!, disableEffects: n[11]!, ppm: n[12]!, chance: n[13]!, cooldown: n[14]!, charges: n[15]! };
}
// spell_enchant_proc_data (SpellMgr::LoadSpellEnchantProcData, SM l.2580–2614) of the premades' enchants; no update touches the table
// (read 6 Dec 2026).
const enchantProc: Record<number, { customChance: number; ppm: number; procEx: number; attributes: number }> = {};
for (const row of query("SELECT entry, customChance, PPMChance, procEx, attributeMask FROM spell_enchant_proc_data")) {
  const n = row.map(Number);
  if (enchantments[n[0]!]) enchantProc[n[0]!] = { customChance: n[1]!, ppm: n[2]!, procEx: n[3]!, attributes: n[4]! };
}
// spell_script_names is a multimap (ObjectMgr.cpp l.6400): a spell may carry several scripts.
const spellScripts: Record<number, string[]> = {};
for (const [id, name] of query("SELECT spell_id, ScriptName FROM spell_script_names"))
  for (const spell of byRank(Number(id))) if (spells[spell]) (spellScripts[spell] ??= []).push(name!);
// The rank of every exported spell in its chain, and the chains themselves (MAGE l.849–853 asks for Living Bomb's).
const ranks: Record<number, number> = {}, rankChains: Record<number, number[]> = {};
for (const id of Object.keys(spells).map(Number)) {
  const chain = chainOfSpell.get(id);
  if (!chain) continue;
  ranks[id] = chain.indexOf(id) + 1;
  rankChains[chain[0]!] = chain;
}
// The chains the scripts ask GetAuraOfRankedSpell for without an exported rank (scripts/casts.ts SCRIPT_RANK_CHAINS).
for (const first of SCRIPT_RANK_CHAINS) {
  const chain = chainOfSpell.get(first);
  if (!chain || chain[0] !== first) throw new Error(`SCRIPT_RANK_CHAINS: ${first} is not the first rank of a spell_ranks chain`);
  rankChains[first] = chain;
}
// CONDITION_SOURCE_TYPE_SPELL_PROC 24 (SA l.2323–2327: ConditionSourceInfo(actor, actionTarget)): each exported spell's rows. The
// engine builds CONDITION_AURA 1 (CM l.60–65) and throws on any other type (data.ts procConditionsOf's readers).
const procConditions: Record<number, { target: number; type: number; value1: number; value2: number; negative: boolean; elseGroup: number }[]> = {};
for (const [entry, target, type, v1, v2, negative, elseGroup] of query("SELECT SourceEntry, ConditionTarget, ConditionTypeOrReference, ConditionValue1, ConditionValue2, NegativeCondition, ElseGroup FROM conditions WHERE SourceTypeOrReferenceId = 24"))
  if (spells[Number(entry)]) (procConditions[Number(entry)] ??= []).push({ target: Number(target), type: Number(type), value1: Number(v1), value2: Number(v2), negative: negative === "1", elseGroup: Number(elseGroup) });
// SpellShapeshiftForm.dbc's flags1 (field 19, DBCStructure.h l.1852–1866) of every form a spec's self buff gives: CheckShapeshift
// reads SHAPESHIFT_FLAG_STANCE and SHAPESHIFT_FLAG_CAN_ONLY_CAST_SHAPESHIFT_SPELLS (SI l.1468–1520, UnitDefines.h l.107–117).
const shapeshiftForms = shapeshiftDbc;
const forms: Record<number, number> = {};
// And its attackSpeed (field 22): Player::InitDataForForm's attack time in the form (P l.10778–10782) and IsAttackSpeedOverridenShapeShift
// (U l.15171–15178: the form's weapon damage, SS l.590–595); 0 for a form without one (the Feral Druid, 11 Dec 2026).
const formAttackSpeeds: Record<number, number> = {};
// And its creatureType (field 20, int32: −1 or 0 for none), the target's creature type in the form (the client's 0x71f300, Unit::GetCreatureType
// U l.11598–11611; clientTargets.ts rangeTargetOf, 17 Dec 2026).
const formCreatureTypes: Record<number, number> = {};
// The forms of the spec self buffs, and of the charm tables' spells (17 Dec 2026: the shamans' Ghost Wolf 2645, form 16, a held form whose
// sheet reads flags1 through CheckShapeshift; character/held.ts), and the forms a kit spell's aura gives in the fight (Stealth 1784's
// FORM_STEALTH 30, the Combat Rogue 17 Dec 2026; spells/stealth.ts heldForm), and the stances a runner casts in the fight (specs.ts STANCE_SPELLS).
// And Spirit of Redemption's 27827 (FORM_SPIRITOFREDEMPTION 32; casts.ts SPIRIT_OF_REDEMPTION, the Holy Priest, 17 Dec 2026).
const formSpells = new Set([...Object.values(SPECS).flatMap((def) => def.self), ...Object.values(charmSpells).flatMap((row) => Object.values(row.slots)), ...Object.values(KITS).flat(), ...STANCE_SPELLS,
  SPIRIT_OF_REDEMPTION.spell]);
// And every other exported spell's form: a triggered one a kit spell brings along (Lichborne 49039's 50397, FORM_UNDEAD 25, 19 Dec 2026).
for (const id of Object.keys(spells)) formSpells.add(Number(id));
for (const id of formSpells) for (const e of spells[id]?.effects ?? [])
  if (e.aura === 36) {
    const r = shapeshiftForms.row(e.misc); if (r === undefined) throw new Error(`form ${e.misc} of ${id}: no SpellShapeshiftForm row`);
    forms[e.misc] = shapeshiftForms.u32(r, 19); formAttackSpeeds[e.misc] = shapeshiftForms.u32(r, 22); formCreatureTypes[e.misc] = shapeshiftForms.u32(r, 20) | 0;
  }

// The aura links of every exported spell (above), in the table's order (mSpellLinkedMap's vector, SM l.2669).
const auraLinks: Record<number, number[]> = {};
for (const [trigger, links] of auraLinkRows) if (spells[trigger]) auraLinks[trigger] = links;
// The type-0 links of every exported spell: cast links by the casting spell, remove links by the removed aura (above).
const castLinks: Record<number, number[]> = {}, removeLinks: Record<number, number[]> = {};
for (const [trigger, links] of castLinkRows) if (spells[trigger]) castLinks[trigger] = links;
for (const [trigger, links] of removeLinkRows) if (spells[trigger]) removeLinks[trigger] = links;
// The type-1 (hit) links of every exported spell, by the hitting spell (Spell::DoTriggersOnSpellHit, S l.3411–3424; Repentance 20066's
// −61840, 17 Dec 2026: the charmed Retribution Paladin's stun slot).
const hitLinks: Record<number, number[]> = {};
for (const [trigger, links] of hitLinkRows) if (spells[trigger]) hitLinks[trigger] = links;
// The spell_pet_auras rows of every exported spell (above).
const petAuras: Record<number, { effect: number; pet: number; aura: number }[]> = {};
for (const [spell, rows] of petAuraRows) if (spells[spell]) petAuras[spell] = rows;

// GetFirstRankSpell (SpellMgr::GetFirstSpellInChain) of every exported spell above its chain's first rank (stage S5a1: the stack rules read
// a spell's groups by its first rank, SM l.728–732); data.ts firstRankOf gives an exported spell outside this map itself.
const firstRanks: Record<number, number> = {};
for (const id of Object.keys(spells).map(Number)) { const chain = chainOfSpell.get(id); if (chain && chain[0] !== id) firstRanks[id] = chain[0]!; }

// The breakable crowd controls' damage cap (AuraEffect::CalculateAmount SAE l.490–522; charmed runners Task 8): a level-80 warrior's
// creature_classlevelstats BaseHealth[EXPANSION_WRATH_OF_THE_LICH_KING] (basehp2) for the caster's level 80, / 4.75f, as the int32 amount.
const ccBaseHealth = query(`SELECT basehp2 FROM creature_classlevelstats WHERE level = ${LEVEL} AND class = 1`).map((r) => Number(r[0]));
if (ccBaseHealth.length !== 1 || !(ccBaseHealth[0]! > 0)) throw new Error(`creature_classlevelstats: no basehp2 for level ${LEVEL}, class 1`);
const ccDamageCap = Math.trunc(Math.fround(Math.fround(ccBaseHealth[0]!) / Math.fround(4.75)));

writeFileSync(OUT, `${JSON.stringify({
  source: `node tools/character-data.ts: acore_world (player_class_stats, player_race_stats, item_template), the client's DBCs (ItemSet, TalentTab, Talent, GlyphProperties, gt*, Spell, SpellRadius, spell_bonus_data, spell_threat, spell_proc, spell_script_names, spell_ranks, spell_linked_spell, spell_pet_auras, gameobject_template), ${PREMADE}`,
  level: LEVEL, classes, races, specs, items, itemSets, gt, spells, enchantments, enhancements, enchantProc, spellBonus, spellThreat, spellProc, procConditions, forms, formAttackSpeeds, formCreatureTypes, spellScripts, ranks, rankChains,
  spellGroups, spellGroupRules, sameEffectAuras, sameEffectSharedMisc, sameEffectTies, firstRanks, auraLinks, castLinks, removeLinks, hitLinks, petAuras, charmSpells, ccDamageCap,
  providers, deferred, notBuilt, choices,
  moduleCasts, moduleSpells, absentSpells: [...absent].sort((a, b) => a - b), serverOnlySpells: [...new Set(serverOnly)].sort((a, b) => a - b), creatureEntries, creatureImmunities, creatureCombat, pets, gameObjects, carried, summonProperties: summonPropertiesOut, summonCreatures,
}, null, 1)}\n`);
console.log(`wrote ${OUT}: ${Object.keys(classes).length} classes, ${Object.keys(specs).length} specs, ${Object.keys(items).length} items, ${Object.keys(itemSets).length} sets, ${Object.keys(spells).length} spells`);
