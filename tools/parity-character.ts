// The sheet's parity check against the AzerothCore reference server (stage S0 of the real characters,
// docs/superpowers/specs/2026-11-22-character-sheets-s0-design.md, "Checking it"): makes the reference
// character of a class and role what our sheet assumes, through the reference client's chat (GM
// commands) and Lua, then reads its stats as the server sends them and stores them as a fixture.
//   node tools/parity-character.ts setup deathknight:tank     level 80, talents, glyphs, gear, buffs
//   node tools/parity-character.ts read deathknight:tank      its stats → tests/fixtures/sheets/<key>.json
//   node tools/parity-character.ts verify priest:healer       read-only: the gear slots still missing (exit 1 when any)
// The page must be in the world with that character (tools/agent.ts enter-world), on a GM account.
// Gems and enchants cannot be put on by command: the fixture is taken without them (the sheet's
// `enhancements: false`).

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import data from "../src/generated/characters.json" with { type: "json" };
import { gearSlots, missingGear } from "./parity-gear.ts";
import { RAID_BUFFS, specOf } from "../src/engine/character/specs.ts";
import type { Role } from "../src/engine/types.ts";
import { readSheetStats } from "./parity-drive.ts";

const [command, key] = process.argv.slice(2);
if (!command || !key) throw new Error("usage: node tools/parity-character.ts setup|read|verify <class:role>");
const [cls, role] = key.split(":") as [string, Role];
const D = data as unknown as { specs: Record<string, { talents: number[]; glyphs: number[] }> };

function lua(code: string): unknown[] {
  const out = execFileSync("node", ["tools/agent.ts", "lua", code, "--timeout", "60000"], { encoding: "utf8" });
  const answer = JSON.parse(out) as { ok: boolean; values?: unknown[]; error?: string };
  if (!answer.ok) throw new Error(`lua failed: ${answer.error ?? out}`);
  return answer.values ?? [];
}
const say = (commands: string[]) => lua(commands.map((c) => `SendChatMessage(${JSON.stringify(c)}, "SAY")`).join(" "));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The last n chat lines (S6b's parity-paladin.ts chatTail): the server's answers to the GM commands. */
const chatTail = (n: number): string => String(lua(`local f = DEFAULT_CHAT_FRAME local out = {} for i = math.max(1, f:GetNumMessages() - ${n - 1}), f:GetNumMessages() do out[#out+1] = (f:GetMessageInfo(i)) end return table.concat(out, string.char(10))`)[0] ?? "");
/** The worn items by inventory slot (GetInventoryItemID, slots 1–19). */
function wornItems(): Map<number, number> {
  const text = String(lua("local t={} for s=1,19 do local id=GetInventoryItemID('player',s) if id then t[#t+1]=s..':'..id end end return table.concat(t,' ')")[0] ?? "");
  return new Map(text.split(" ").filter(Boolean).map((e) => e.split(":").map(Number) as [number, number]));
}

if (command === "setup") {
  const spec = D.specs[key];
  if (!spec) throw new Error(`no spec ${key}`);
  const level = Number(lua("return UnitLevel('player')")[0]);
  if (level < 80) say([`.levelup ${80 - level}`]);
  await sleep(1500);
  // Skills at their level-80 maximum (weapon and defence), and the Ashen Verdict's reputation for its rings.
  say([".maxskill", ".modify reputation 1156 42999"]);
  await sleep(1500);
  // Talents and glyphs as spells (their passive auras are what the sheet reads), then the self buffs.
  for (let i = 0; i < spec.talents.length; i += 8) { say(spec.talents.slice(i, i + 8).map((s) => `.learn ${s}`)); await sleep(800); }
  say(spec.glyphs.map((s) => `.learn ${s}`));
  await sleep(800);
  // One item at a time: add it, then equip it at once (S7b Task 1). Adding all 16 first overflowed the backpack: it has 16 slots
  // (Player.h l.692–693, INVENTORY_SLOT_ITEM_START 23 … _END 39), and a new Human Priest keeps one of them for the Hearthstone 6948.
  // The rest of her start outfit (CharStartOutfit.dbc race 1, class 5: 6098, 52, 53, 51, 35; read from the client's DBC on 6 Dec
  // 2026) is equipped at creation (Player.cpp l.631–665; StoreNewItemInBestSlots l.764–778 equips before it stores), and
  // playercreateinfo_item has no row for her in the base data (data/sql/base/db_world/playercreateinfo_item.sql; the live table
  // was not read [I]). So 15 slots were free, and the 16th `.additem` (the wand 50033, JEWELRY slot 18, last) found no space:
  // HandleAddItemCommand then answers LANG_ITEM_CANNOT_CREATE in chat and creates nothing (cs_misc.cpp l.1894–1902). Equipping
  // each item before the next puts a swapped-out starting item into the bag slot the new one freed.
  for (const { slot, item } of gearSlots(key)) {
    say([`.additem ${item}`]);
    await sleep(1200);
    // Equip it into its slot (the visible slot numbers are inventory slots: 1 head … 18 ranged; 11/12 the rings, 13/14 the
    // trinkets): pick it up from the bags and put it on (PickupContainerItem, EquipCursorItem). A second ring or trinket, and a
    // dual wielder's two one-handers, need their slot (AutoEquipCursorItem puts a second one-hander into the main hand again;
    // S12a1 Task 1); anything else is put on where it goes (AutoEquipCursorItem).
    const put = (slot >= 11 && slot <= 14) || slot === 16 || slot === 17 ? `EquipCursorItem(${slot})` : "AutoEquipCursorItem()";
    lua(`ClearCursor() for b=0,4 do for s=1,GetContainerNumSlots(b) do if GetContainerItemID(b,s)==${item} then PickupContainerItem(b,s) ${put} return end end end`);
    await sleep(600);
  }
  await sleep(1000);
  const missing = missingGear(gearSlots(key), wornItems());
  if (missing.length > 0) {
    throw new Error(`gear missing after setup: ${missing.map((m) => `slot ${m.slot} wants ${m.item}, wears ${m.worn ?? "nothing"}`).join("; ")}\nchat:\n${chatTail(6)}`);
  }
  say([...specOf(cls, role).self, ...RAID_BUFFS].map((s) => `.aura ${s}`));
  await sleep(1500);
  console.log(JSON.stringify(Object.fromEntries(wornItems())));
} else if (command === "verify") {
  // Read-only: the wanted gear slots the character does not wear (S7b Task 1; Task 7 runs it on Paritypri).
  const missing = missingGear(gearSlots(key), wornItems());
  console.log(JSON.stringify({ key, missing }));
  if (missing.length > 0) process.exitCode = 1;
} else if (command === "read") {
  // The stats the server sends and the buffs it holds as read (tools/parity-drive.ts readSheetStats, moved from here in S5b Task 33).
  const { buffs, stats } = readSheetStats();
  mkdirSync("tests/fixtures/sheets", { recursive: true });
  const file = `tests/fixtures/sheets/${key.replace(":", "-")}.json`;
  writeFileSync(file, `${JSON.stringify({ key, source: "AzerothCore reference server via the reference client (tools/parity-character.ts), without gems and enchants", read: new Date().toISOString().slice(0, 10), buffs, stats }, null, 1)}\n`);
  console.log(file, JSON.stringify(stats));
}
