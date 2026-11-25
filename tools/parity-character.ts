// The sheet's parity check against the AzerothCore reference server (stage S0 of the real characters,
// docs/superpowers/specs/2026-11-22-character-sheets-s0-design.md, "Checking it"): makes the reference
// character of a class and role what our sheet assumes, through the reference client's chat (GM
// commands) and Lua, then reads its stats as the server sends them and stores them as a fixture.
//   node tools/parity-character.ts setup deathknight:tank     level 80, talents, glyphs, gear, buffs
//   node tools/parity-character.ts read deathknight:tank      its stats → tests/fixtures/sheets/<key>.json
// The page must be in the world with that character (tools/agent.ts enter-world), on a GM account.
// Gems and enchants cannot be put on by command: the fixture is taken without them (the sheet's
// `enhancements: false`).

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import data from "../src/generated/characters.json" with { type: "json" };
import { GEAR, JEWELRY } from "../src/training/Gear.ts";
import { RAID_BUFFS, specOf } from "../src/engine/character/specs.ts";
import type { Role } from "../src/engine/types.ts";

const [command, key] = process.argv.slice(2);
if (!command || !key) throw new Error("usage: node tools/parity-character.ts setup|read <class:role>");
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
  const items = [...Object.values(GEAR[key] ?? {}), ...Object.values(JEWELRY[key] ?? {})];
  for (let i = 0; i < items.length; i += 8) { say(items.slice(i, i + 8).map((id) => `.additem ${id}`)); await sleep(1200); }
  await sleep(1500);
  // Equip each item into its slot (the visible slot numbers are inventory slots: 1 head … 18 ranged; 11/12
  // the rings, 13/14 the trinkets): pick it up from the bags, put it on the slot (PickupContainerItem,
  // EquipCursorItem).
  for (const [slot, id] of Object.entries({ ...(GEAR[key] ?? {}), ...(JEWELRY[key] ?? {}) })) {
    // A second ring or trinket needs its slot; anything else is put on where it goes (AutoEquipCursorItem).
    const put = Number(slot) >= 11 && Number(slot) <= 14 ? `EquipCursorItem(${slot})` : "AutoEquipCursorItem()";
    lua(`ClearCursor() for b=0,4 do for s=1,GetContainerNumSlots(b) do if GetContainerItemID(b,s)==${id} then PickupContainerItem(b,s) ${put} return end end end`);
    await sleep(600);
  }
  await sleep(1000);
  say([...specOf(cls, role).self, ...RAID_BUFFS].map((s) => `.aura ${s}`));
  await sleep(1500);
  console.log(JSON.stringify(lua("local t={} for s=1,19 do local id=GetInventoryItemID('player',s) if id then t[#t+1]=s..':'..id end end return table.concat(t,' ')")));
} else if (command === "read") {
  // The stats the server sends (UnitStat, UnitArmor, …; CR_ constants of the client's Lua).
  const values = lua(`local s={}
    s.level=UnitLevel('player') s.health=UnitHealthMax('player') s.mana=UnitPowerMax('player',0)
    for i=1,5 do local base,stat=UnitStat('player',i) s['stat'..i]=stat end
    local _,armor=UnitArmor('player') s.armor=armor
    local b,p,n=UnitAttackPower('player') s.ap=b+p+n
    local mn,mx=UnitDamage('player') s.minDamage=mn s.maxDamage=mx
    local rb,rp,rn=UnitRangedAttackPower('player') s.rap=rb+rp+rn
    s.sp=GetSpellBonusDamage(3) s.heal=GetSpellBonusHealing()
    s.meleeCrit=GetCritChance() s.spellCrit=GetSpellCritChance(3) s.rangedCrit=GetRangedCritChance()
    s.meleeHit=GetCombatRatingBonus(CR_HIT_MELEE) s.spellHit=GetCombatRatingBonus(CR_HIT_SPELL)
    s.expertise=GetExpertise() if UnitDefense then local db,dm=UnitDefense('player') s.defense=db+dm end s.defenseRating=GetCombatRatingBonus(CR_DEFENSE_SKILL)
    s.dodge=GetDodgeChance() s.parry=GetParryChance() s.block=GetBlockChance() if GetShieldBlock then s.blockValue=GetShieldBlock() end
    if GetManaRegen then local r1,r2=GetManaRegen() s.mp5Resting=r1*5 s.mp5Casting=r2*5 end
    local o={} for k,v in pairs(s) do o[#o+1]=k..'='..tostring(v) end return table.concat(o,';')`)[0] as string;
  // The buffs it holds as read (the sheet is compared with exactly these).
  const buffs = String(lua("local t={} for i=1,40 do local n,_,_,_,_,_,_,_,_,_,id=UnitBuff('player',i) if n then t[#t+1]=id end end return table.concat(t,',')")[0]).split(",").filter(Boolean).map(Number);
  const stats: Record<string, number> = {};
  for (const pair of values.split(";")) { const [k, v] = pair.split("="); stats[k!] = Number(v); }
  mkdirSync("tests/fixtures/sheets", { recursive: true });
  const file = `tests/fixtures/sheets/${key.replace(":", "-")}.json`;
  writeFileSync(file, `${JSON.stringify({ key, source: "AzerothCore reference server via the reference client (tools/parity-character.ts), without gems and enchants", read: new Date().toISOString().slice(0, 10), buffs, stats }, null, 1)}\n`);
  console.log(file, JSON.stringify(stats));
}
