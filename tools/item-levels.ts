// The premade gear's item level, quality and inventory type, read from AzerothCore's world database dump
// (.pb-build/data/sql/base/db_world/item_template.sql: entry col 0, Quality col 6, InventoryType col 12, ItemLevel col 15; the
// CREATE TABLE's column order). No update in .pb-build/data/sql/updates/db_world changes ItemLevel or Quality (checked 13 Dec 2026: the
// 15 updates naming item_template set damage, flags, totem category, disenchant id, buy count and locale rows). Written to
// src/generated/item-levels.json (git-ignored, as characters.json). mod-playerbots' gear score reads these (lifetime.ts).
//   node tools/item-levels.ts
import { readFileSync, writeFileSync } from "node:fs";
import { GEAR, JEWELRY } from "../src/training/Gear.ts";

const DUMP = ".pb-build/data/sql/base/db_world/item_template.sql";
const wanted = new Set<number>();
for (const table of [GEAR, JEWELRY]) for (const slots of Object.values(table)) for (const entry of Object.values(slots ?? {})) wanted.add(entry as number);

const text = readFileSync(DUMP, "utf8");
const out: Record<number, { level: number; quality: number; inventoryType: number }> = {};
// Each row is "(entry,class,subclass,SoundOverrideSubclass,'name',displayid,Quality,Flags,FlagsExtra,BuyCount,BuyPrice,SellPrice,
// InventoryType,AllowableClass,AllowableRace,ItemLevel,...": the name is a quoted string (with '' or \' inside).
const row = /\((\d+),(-?\d+),(-?\d+),(-?\d+),'((?:[^'\\]|\\.|'')*)',(-?\d+),(-?\d+),(-?\d+),(-?\d+),(-?\d+),(-?\d+),(-?\d+),(-?\d+),(-?\d+),(-?\d+),(-?\d+),/g;
for (const m of text.matchAll(row)) {
  const entry = Number(m[1]);
  if (!wanted.has(entry)) continue;
  out[entry] = { quality: Number(m[7]), inventoryType: Number(m[13]), level: Number(m[16]) };
}
const missing = [...wanted].filter((e) => !out[e]);
if (missing.length) throw new Error(`item-levels: no row in ${DUMP} for ${missing.join(", ")}`);
writeFileSync("src/generated/item-levels.json", JSON.stringify(out) + "\n");
console.log(`item-levels: ${Object.keys(out).length} items`);
