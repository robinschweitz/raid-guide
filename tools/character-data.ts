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
import { SCRIPT_CASTS } from "../src/engine/spells/scripts/casts.ts";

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
// The kits' spells, the spells their scripts cast (S1b) and, below, every spell an exported spell triggers:
// all of them get cast fields.
const kitIds = new Set(Object.values(KITS).flat());
const castIds = new Set<number>([...kitIds, ...Object.values(SCRIPT_CASTS).flat()]);
for (const id of castIds) spellIds.add(id);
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
  /** AttributesEx1–7 (also on passive spells, which the proc system reads), the DBC's proc defaults (SM
   * l.2119–2126), and a talent spell's rank (Talent.dbc). */
  attributesEx: number[]; procFlags: number; procChance: number; procCharges: number; talentRank?: number;
  /** `i`: the effect's index (0–2), which spell modifiers name (SPELLMOD_EFFECT1/2/3). `points` is the
   * smallest value (BasePoints + 1 when DieSides > 0); a roll adds 0 … dieSides − 1 (SpellEffectInfo::CalcValue). */
  effects: { i: number; effect: number; aura: number; points: number; dieSides: number; perLevel: number; bonusMultiplier: number; target: number; targetB: number; radius: number; misc: number; miscB: number; trigger: number; amplitude: number; classMask: [number, number, number] }[];
  /** A cast spell's cast fields (a kit's, a script's or a triggered spell); absent for passive spells. */
  cast?: { castTime: number; recovery: number; categoryRecovery: number; category: number; gcdCategory: number; gcd: number; duration: number; maxDuration: number;
    powerType: number; manaCost: number; manaCostPct: number; range: number; speed: number; dmgClass: number; attributesEx: number[]; baseLevel: number; spellLevel: number; maxLevel: number; stackAmount: number;
    interruptFlags: number; channelInterruptFlags: number; maxTargets: number; rangeIndex: number; targets: number };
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
const spellDbc = dbc("Spell.dbc");
// The closure of triggered spells: an aura effect (SpellEffectInfo::IsAura, SI l.363–366, 378–407) of
// PROC_TRIGGER_SPELL 42 (AuraEffect::HandleProcTriggerSpellAuraProc, SAE l.6935–6950), PERIODIC_TRIGGER_SPELL 23
// (SAE l.6032), their _WITH_VALUE forms 231 (SAE l.6952) and 227 (SAE l.6273), or the effects TRIGGER_SPELL 64
// (Spell::EffectTriggerSpell, SpellEffects.cpp l.808), TRIGGER_MISSILE 32 (l.984), TRIGGER_SPELL_WITH_VALUE 142 and TRIGGER_MISSILE_SPELL_WITH_VALUE 148 (l.220)
// names a spell the runner casts. A trigger id Spell.dbc does not have is nothing in AzerothCore too
// (SAE l.6946–6949), unless the server's spell_dbc has it (Blood Presence 63611 triggers 1206 "Dummy Proc"): its
// record comes from the spell_dbc fallback below without cast fields, so casting it throws in spellInfo(). The
// spell_dbc spells' own triggers are followed too (72958 triggers 72957).
const TRIGGER_AURA_EFFECTS = new Set([6, 27, 35, 65, 119, 128, 129, 143]);
/** A spell's effects as [Effect, ApplyAuraName, TriggerSpell]: Spell.dbc's, else the server's spell_dbc, else none. */
const triggerFields = (id: number): [number, number, number][] | undefined => {
  const row = spellDbc.row(id);
  if (row !== undefined) return [0, 1, 2].map((e) => [spellDbc.u32(row, 71 + e), spellDbc.u32(row, 95 + e), spellDbc.u32(row, 116 + e)]);
  const r = query(`SELECT ${[1, 2, 3].map((i) => `Effect_${i}, EffectAura_${i}, EffectTriggerSpell_${i}`).join(", ")} FROM spell_dbc WHERE ID = ${id}`)[0];
  return r && [0, 1, 2].map((e) => [Number(r[3 * e]), Number(r[3 * e + 1]), Number(r[3 * e + 2])]);
};
{
  const queue = [...spellIds], seen = new Set(queue);
  while (queue.length) {
    for (const [effect, aura, trigger] of triggerFields(queue.shift()!) ?? []) {
      const triggers = trigger && ((TRIGGER_AURA_EFFECTS.has(effect) && [42, 23, 231, 227].includes(aura)) || [64, 32, 142, 148].includes(effect));
      if (!triggers || castIds.has(trigger) || !triggerFields(trigger)) continue;
      spellIds.add(trigger);
      if (spellDbc.row(trigger) !== undefined) castIds.add(trigger);
      if (!seen.has(trigger)) { seen.add(trigger); queue.push(trigger); }
    }
  }
}
// Living Bomb's DUMMY effect names its explosion by amount, not by trigger (MAGE l.784): the kit lists it.
const spellRadius = dbc("SpellRadius.dbc");
/** SpellEffectInfo::CalcRadius (SI l.554–571) for a level-80 caster, before SPELLMOD_RADIUS. */
const radiusOf = (index: number): number => {
  const r = spellRadius.row(index);
  return r === undefined ? 0 : Math.min(spellRadius.f32(r, 1) + spellRadius.f32(r, 2) * LEVEL, spellRadius.f32(r, 3));
};
const castTimes = dbc("SpellCastTimes.dbc"), durations = dbc("SpellDuration.dbc"), spellRanges = dbc("SpellRange.dbc");
/** ActiveIconID (field 134), which SIC l.5297 reads. */
const activeIcon = new Map<number, number>();
const names = new Map((await records.records("enGB", [...spellIds])).map((r) => [r.id, { name: r.name, rank: r.rank ?? "" }]));
for (const id of spellIds) {
  const row = spellDbc.row(id);
  if (row === undefined) continue;
  const u = (f: number) => spellDbc.u32(row, f), i32 = (f: number) => u(f) | 0;
  activeIcon.set(id, u(134));
  const effects: SpellOut["effects"] = [];
  for (let e = 0; e < 3; e++) {
    if (!u(71 + e)) continue;
    // AzerothCore's amount: basePoints + 1 when dieSides is 1 (the client's DBC stores one less).
    effects.push({ i: e, effect: u(71 + e), aura: u(95 + e), points: i32(80 + e) + (i32(74 + e) > 0 ? 1 : 0), dieSides: i32(74 + e), perLevel: spellDbc.f32(row, 77 + e),
      bonusMultiplier: spellDbc.f32(row, 229 + e), target: u(86 + e), targetB: u(89 + e), radius: radiusOf(u(92 + e)), misc: i32(110 + e), miscB: i32(113 + e), trigger: u(116 + e), amplitude: u(98 + e), classMask: [u(122 + 3 * e), u(123 + 3 * e), u(124 + 3 * e)] });
  }
  spells[id] = {
    name: names.get(id)?.name ?? "", rank: names.get(id)?.rank ?? "",
    attributes: u(4), stances: u(12), stancesNot: u(14), itemClass: i32(68), itemSubclassMask: i32(69), itemInventoryMask: i32(70),
    icon: u(133), family: u(208), familyFlags: [u(209), u(210), u(211)], school: u(225), effects,
    attributesEx: [5, 6, 7, 8, 9, 10, 11].map(u), procFlags: u(34), procChance: u(35), procCharges: u(36), ...(talentRank.has(id) ? { talentRank: talentRank.get(id)! } : {}),
  };
  if (castIds.has(id)) {
    const cast = castTimes.row(u(28)), duration = durations.row(u(40)), range = spellRanges.row(u(46));
    spells[id]!.cast = {
      castTime: cast === undefined ? 0 : castTimes.i32(cast, 1), recovery: u(29), categoryRecovery: u(30), category: u(1), gcdCategory: u(205), gcd: u(206),
      duration: duration === undefined ? 0 : durations.i32(duration, 1), maxDuration: duration === undefined ? 0 : durations.i32(duration, 3),
      powerType: i32(41), manaCost: u(42), manaCostPct: u(204), range: range === undefined ? 0 : spellRanges.f32(range, 3), speed: spellDbc.f32(row, 47),
      dmgClass: u(213), attributesEx: [5, 6, 7, 8, 9, 10, 11].map(u), baseLevel: u(38), spellLevel: u(39), maxLevel: u(37), stackAmount: u(49),
      interruptFlags: u(31), channelInterruptFlags: u(33), maxTargets: u(212), rangeIndex: u(46), targets: u(16),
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
      attributesEx: [0, 0, 0, 0, 0, 0, 0], procFlags: 0, procChance: 0, procCharges: 0,
      effects: [0, 1, 2].map((i) => ({ i, effect: n(2 + 7 * i), aura: n(3 + 7 * i), points: n(4 + 7 * i) + (n(5 + 7 * i) > 0 ? 1 : 0), misc: n(6 + 7 * i), miscB: 0, trigger: n(7 + 7 * i), amplitude: n(8 + 7 * i), dieSides: n(5 + 7 * i), perLevel: 0, bonusMultiplier: 1, target: 0, targetB: 0, radius: 0, classMask: [0, 0, 0] as [number, number, number] })).filter((e) => e.effect !== 0),
    };
  }
}
for (const id of spellIds) if (!spells[id]) throw new Error(`neither Spell.dbc nor spell_dbc has ${id}`);
// SpellInfoCorrections.cpp (SpellMgr::LoadSpellInfoCorrections, SIC l.39–5430): AzerothCore changes these spells
// when it loads Spell.dbc. Every ApplySpellFix that names an exported spell is here, then the loop over all spells
// (SIC l.5248–5329). A correction to a field the export does not carry is listed with "(not exported)"; a field
// only cast spells carry (duration, speed, spell level, max targets, recovery, category) is set where the spell
// has cast fields. The record's attributesEx and a cast spell's cast.attributesEx are the same fields.
const setAttrEx = (s: SpellOut, ex: number, set: number, clear = 0) => {
  s.attributesEx[ex - 1] = ((s.attributesEx[ex - 1]! | set) & ~clear) >>> 0;
  if (s.cast) s.cast.attributesEx = [...s.attributesEx];
};
/** Effects[i], made when Spell.dbc leaves it empty (the export drops effects whose Effect is 0). */
const effectOf = (s: SpellOut, i: number): SpellOut["effects"][number] => {
  let e = s.effects.find((x) => x.i === i);
  if (!e) {
    e = { i, effect: 0, aura: 0, points: 0, dieSides: 0, perLevel: 0, bonusMultiplier: 0, target: 0, targetB: 0, radius: 0, misc: 0, miscB: 0, trigger: 0, amplitude: 0, classMask: [0, 0, 0] };
    s.effects.push(e);
    s.effects.sort((a, b) => a.i - b.i);
  }
  return e;
};
const classMask = (s: SpellOut, i: number, mask: [number, number, number]) => { effectOf(s, i).classMask = mask.map((m) => m >>> 0) as [number, number, number]; };
const orClassMask = (s: SpellOut, i: number, word: number, bits: number) => { const e = effectOf(s, i); e.classMask[word] = (e.classMask[word]! | bits) >>> 0; };
const setClassMaskWords = (s: SpellOut, i: number, w0: number, w2: number) => { const e = effectOf(s, i); e.classMask[0] = w0 >>> 0; e.classMask[2] = w2 >>> 0; };
// SharedDefines.h (SD) bits used below.
const ATTR1_ALLOW_WHILE_STEALTHED = 0x20, ATTR1_NO_REFLECTION = 0x80, ATTR1_NO_THREAT = 0x400;                // SD l.412, 414, 417
const ATTR2_IGNORE_LINE_OF_SIGHT = 0x4;                                                                       // SD l.446
const ATTR3_COMPLETELY_BLOCKED = 0x8, ATTR3_DOT_STACKING_RULE = 0x80, ATTR3_SUPPRESS_CASTER_PROCS = 0x10000;  // SD l.484, 488, 497
const ATTR3_SUPPRESS_TARGET_PROCS = 0x20000, ATTR3_CAN_PROC_FROM_PROCS = 0x04000000;                          // SD l.498, 507
const ATTR4_DAMAGE_DOESNT_BREAK_AURAS = 0x4000, ATTR6_NO_CATEGORY_COOLDOWN_MODS = 0x80000000;                 // SD l.532, 623
const ATTR7_DONT_CAUSE_SPELL_PUSHBACK = 0x40;                                                                 // SD l.635
/** [the spells, the fix], in the file's order: a later fix for a spell runs after an earlier one, as at load. */
const CORRECTIONS: [readonly number[], (s: SpellOut) => void][] = [
  // SIC l.182–192: Glyph of Life Tap, Heart of the Crusader, Rapid Killing.
  [[63320, 20335, 20336, 20337, 53228, 53232], (s) => setAttrEx(s, 3, ATTR3_CAN_PROC_FROM_PROCS)],
  // SIC l.233–237: Divine Storm's damage.
  [[53385], (s) => { if (s.cast) s.cast.maxTargets = 4; }],
  // SIC l.261–277: ProcCharges 1 (Hot Streak 48108, Clearcasting 34754, Fireball! 57761 and others).
  [[17941, 22008, 31834, 34754, 34936, 48108, 51124, 54741, 64823, 34477, 18820, 57761], (s) => { s.procCharges = 1; }],
  // SIC l.279–283: Tidal Waves.
  [[53390], (s) => { s.procCharges = 2; }],
  // SIC l.332–339: Elemental Oath's effect 2 is a flat SPELLMOD_EFFECT2 (SpellDefines.h l.96) on Elemental Mastery.
  [[51466, 51470], (s) => { const e = effectOf(s, 1); e.effect = 6; e.aura = 107; e.misc = 12; classMask(s, 1, [0, 0x00004000, 0]); }],
  // SIC l.347–351: Natural Shapeshifter's duration 21 (only cast spells carry a duration).
  [[16834, 16835], (s) => { if (s.cast) { const d = durations.row(21)!; s.cast.duration = durations.i32(d, 1); s.cast.maxDuration = durations.i32(d, 3); } }],
  // SIC l.408–412: Marked for Death.
  [[53241, 53243, 53244, 53245, 53246], (s) => classMask(s, 0, [399361, 276955137, 1])],
  // SIC l.414–421: Exploit Weakness, Devious Minds: TARGET_UNIT_CASTER 1, TARGET_UNIT_PET 5 (SD l.1414, 1418).
  [[70728, 70840], (s) => { const e = effectOf(s, 0); e.target = 1; e.targetB = 5; }],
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
  // SIC l.772–776: Killing Spree.
  [[51690], (s) => setAttrEx(s, 1, ATTR1_ALLOW_WHILE_STEALTHED)],
  // SIC l.846–851: Horn of Winter.
  [[57330, 57623], (s) => { effectOf(s, 1).target = 0; setAttrEx(s, 2, ATTR2_IGNORE_LINE_OF_SIGHT); }],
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
  // SIC l.1031–1035: Everlasting Affliction adds Corruption; l.1037–1041: Death's Embrace adds Drain Soul.
  [[47201, 47202, 47203, 47204, 47205], (s) => orClassMask(s, 1, 0, 2)],
  [[47198, 47199, 47200], (s) => orClassMask(s, 1, 0, 0x4000)],
  // SIC l.1065–1069: Combustion 11129's Dispel = DISPEL_NONE (not exported).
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
  // SIC l.1235–1254: Spiritual Healing, Divine Providence, Twin Disciplines affect Prayer of Mending.
  [[14898, 15349, 15354, 15355, 15356, 47562, 47564, 47565, 47566, 47567, 47586, 47587, 47588, 52802, 52803], (s) => orClassMask(s, 0, 1, 0x20)],
  // SIC l.3684–3693: Bauble of True Blood, Althor's Abacus: SPELL_DAMAGE_CLASS_MAGIC, spell level 0 (cast spells only).
  [[71646, 71607, 71610, 71641], (s) => { if (s.cast) { s.cast.dmgClass = 1; s.cast.spellLevel = 0; } }],
  // SIC l.3891–3897: Light's Beacon.
  [[53651], (s) => { setAttrEx(s, 1, ATTR1_NO_THREAT); setAttrEx(s, 2, ATTR2_IGNORE_LINE_OF_SIGHT); setAttrEx(s, 3, ATTR3_DOT_STACKING_RULE); }],
  // SIC l.3969–3974: Mortal Shots: effect 2 removed.
  [[19485, 19487, 19488, 19489, 19490], (s) => { orClassMask(s, 0, 0, 0x00004000); effectOf(s, 1).effect = 0; }],
  // SIC l.4111–4115: Everlasting Affliction's trigger: SPELL_SCHOOL_MASK_SHADOW 32.
  [[47422], (s) => { s.school = 32; }],
  // SIC l.4177–4181: Elemental Mastery.
  [[16166], (s) => classMask(s, 0, [0x00000003, 0x00001000, 0])],
  // SIC l.4519–4541, 4597–4601: Prayer of Fortitude, Gift of the Wild, Arcane Brilliance, Prayer of Spirit, Renewed Hope.
  [[21562, 21564, 25392, 48162, 21849, 21850, 26991, 48470, 69381, 23028, 27127, 43002, 27681, 32999, 48074, 63944], (s) => setAttrEx(s, 2, ATTR2_IGNORE_LINE_OF_SIGHT)],
  // SIC l.4724–4732: the warrior stances' passives.
  [[2457, 2458, 7376], (s) => setAttrEx(s, 3, ATTR3_SUPPRESS_CASTER_PROCS)],
  // SIC l.4946–4970: Heart of the Crusader's effect 2: an APPLY_AURA DUMMY on TARGET_UNIT_TARGET_ENEMY 6 (SD l.1419],
  // triggering its rank's debuff.
  ...([[20335, 21183], [20336, 54498], [20337, 54499]] as const).map(([id, debuff]): [readonly number[], (s: SpellOut) => void] => [[id], (s) => {
    const e = effectOf(s, 1); e.effect = 6; e.target = 6; e.aura = 4; e.trigger = debuff;
  }]),
];
for (const [ids, fix] of CORRECTIONS) for (const id of ids) if (spells[id]) fix(spells[id]!);
// SIC l.5248–5329, for every spell.
for (const [id, s] of Object.entries(spells)) {
  for (const e of s.effects) {
    // SIC l.5258–5270: a charge or jump without speed and family moves at SPEED_CHARGE 42 (MotionMaster.h l.136).
    if ([96, 149, 41, 42, 138].includes(e.effect) && s.cast && !s.cast.speed && !s.family) s.cast.speed = 42;
    if (e.effect === 94) e.target = 1; // SIC l.5272–5276: SPELL_EFFECT_SELF_RESURRECT on TARGET_UNIT_CASTER
    // SIC l.5279–5294: a TARGET_DEST_TRAJ 89 spell's trigger takes its range: not built.
    if (e.target === 89 || e.targetB === 89) throw new Error(`spell ${id}: SIC l.5279–5294 (the trajectory's trigger range) is not built`);
  }
  if (activeIcon.get(Number(id)) === 2158) s.attributes = (s.attributes | 0x40) >>> 0; // SIC l.5296–5299: flight forms are passive (SD l.376)
  // SIC l.5301–5322 by family: Seals of the Pure on Seal of Righteousness; Icy Touch's family flag 0x40; Aimed Shot.
  if (s.family === 10 && s.icon === 25 && s.attributes & 0x40) orClassMask(s, 0, 1, 0x20000000);
  if (s.family === 15 && s.icon === 2721 && s.familyFlags[0] & 0x2) s.familyFlags[0] = (s.familyFlags[0] | 0x40) >>> 0;
  if (s.family === 9 && s.familyFlags[0] & 0x00020000) { setAttrEx(s, 6, ATTR6_NO_CATEGORY_COOLDOWN_MODS); if (s.cast) s.cast.recovery = 10000; }
  // SIC l.5324–5328: Recklessness, Shield Wall, Retaliation (only cast spells carry a category).
  if (s.cast?.category === 132 && s.family === 4) setAttrEx(s, 6, ATTR6_NO_CATEGORY_COOLDOWN_MODS);
  s.effects = s.effects.filter((e) => e.effect !== 0);
}
// The closure above read Spell.dbc before the corrections: no correction may add a trigger it did not follow.
for (const [id, s] of Object.entries(spells)) for (const e of s.effects) {
  const triggers = e.trigger && ((TRIGGER_AURA_EFFECTS.has(e.effect) && [42, 23, 231, 227].includes(e.aura)) || [64, 32, 142, 148].includes(e.effect));
  if (triggers && !spells[e.trigger] && spellDbc.row(e.trigger) !== undefined) throw new Error(`spell ${id}: a correction makes it trigger ${e.trigger}, which the closure did not export`);
}
// AzerothCore's coefficients and threat for the kits (U l.8628–8660: spell_bonus_data before the
// effect's BonusMultiplier; TM l.716–727: spell_threat's pctMod).
const kitList = [...kitIds].join(",");
const spellBonus: Record<number, { direct: number; dot: number; ap: number; apDot: number }> = {};
for (const [entry, direct, dot, ap, apDot] of query(`SELECT entry, direct_bonus, dot_bonus, ap_bonus, ap_dot_bonus FROM spell_bonus_data WHERE entry IN (${kitList})`))
  spellBonus[Number(entry)] = { direct: Number(direct), dot: Number(dot), ap: Number(ap), apDot: Number(apDot) };
const spellThreat: Record<number, number> = {};
for (const [entry, pct] of query(`SELECT entry, pctMod FROM spell_threat WHERE entry IN (${kitList})`)) spellThreat[Number(entry)] = Number(pct);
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
// Proc conditions (CONDITION_SOURCE_TYPE_SPELL_PROC 24, SA l.2323–2327) are not built: the spells that have them
// are listed, and data.ts procOf throws for them (Revitalize 48545: not on Mutated Abomination 70405).
const procConditioned = query("SELECT DISTINCT SourceEntry FROM conditions WHERE SourceTypeOrReferenceId = 24").map(([id]) => Number(id)).filter((id) => spells[id]);

writeFileSync(OUT, `${JSON.stringify({
  source: `node tools/character-data.ts: acore_world (player_class_stats, player_race_stats, item_template), the client's DBCs (ItemSet, TalentTab, Talent, GlyphProperties, gt*, Spell, SpellRadius, spell_bonus_data, spell_threat, spell_proc, spell_script_names, spell_ranks), ${PREMADE}`,
  level: LEVEL, classes, races, specs, items, itemSets, gt, spells, enchantments, enhancements, spellBonus, spellThreat, spellProc, procConditioned, spellScripts, ranks, rankChains,
}, null, 1)}\n`);
console.log(`wrote ${OUT}: ${Object.keys(classes).length} classes, ${Object.keys(specs).length} specs, ${Object.keys(items).length} items, ${Object.keys(itemSets).length} sets, ${Object.keys(spells).length} spells`);
