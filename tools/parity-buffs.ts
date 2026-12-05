// The raid buffs' check against the AzerothCore reference server (stage S5b Task 33, docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md
// "Checks" [Fable]): Valdris, buffed set by set, through the reference client's chat (GM commands) and Lua.
//   bash tools/parity-login.sh Valdris
//   node tools/parity-buffs.ts setup             .gm off, .cheat god off, where he stands (.gps), Improved Faerie Fire learnt, the dummy 31146
//                                                 DISTANCE yd ahead, faced and targeted
//   node tools/parity-buffs.ts sheets            each SETS entry: his buffs off but his own, his self buffs, the set by .aura, the stats
//   node tools/parity-buffs.ts hit [--n 300]     Icy Touch (GM .cast, not triggered) at the dummy, per HIT_SETS: his spell hit auras, the dummy's debuffs
//   node tools/parity-buffs.ts bot               a Death Knight bot in his party (mod-playerbots addclass), at his side, passive, staying
//   node tools/parity-buffs.ts horn              his strength and agility, then the bot casts Horn of Winter (.cast self 57623), again
//   node tools/parity-buffs.ts done              the dummy goes, the bot logs out, the talents unlearnt, the cheats off
// → tests/fixtures/spells/valdris-buffs.json (each command its part)
// One tab in the world as Valdris (GM level 3), the preview servers gateway (--test-login --agent) and web. Everything goes through
// `node tools/agent.ts` (parity-drive.ts); this tool reads no configuration or credentials.
//
// Why `.cast` is not triggered here: the GM command's "triggered" is TRIGGERED_FULL_DEBUG_MASK less DONT_ENTER_COMBAT (cs_cast.cpp
// l.78–89), which holds TRIGGERED_IGNORE_EFFECTS (SpellDefines.h l.161): HandleEffects returns at once (Spell.cpp l.5849–5850) and
// IsNeedSendToClient answers false (l.8471–8472): no aura, no damage, no SMSG_SPELL_GO, so no miss to count. The plain `.cast` runs
// the real path; `.cheat power` skips the rune cost (Spell.cpp l.5620–5623) and `.cheat cooldown` the GCD (l.9281–9283).

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { agent, clickUnit, guidOf, lua, markPackets, packetsOf, placeDummy, playerGuid, readSheetStats, removeDummy, say, sleep } from "./parity-drive.ts";
import { decodeSpellGo } from "./parity-spells-decode.ts";
import { specOf } from "../src/engine/character/specs.ts";

const FILE = "tests/fixtures/spells/valdris-buffs.json";
/**
 * The sets (Step 1's groups, characters.json spellGroups / spellGroupRules through firstRanks), each alone and together:
 * - 1004 (rule 4, EXCLUSIVE_HIGHEST): 1002 Blessing of Might 48932 (first rank 19740) with 1003 Battle Shout 47436 (6673): the larger;
 * - 1124 (rule 3, EXCLUSIVE_SAME_EFFECT): Arcane Brilliance 43002 (23028, also 1083) with Fel Intelligence 57567 (54424): intellect;
 * - 1125 (rule 3): Prayer of Spirit 48074 (27681, also 1085) with Fel Intelligence: spirit.
 * `full` is Valdris's received set in the default raid (buildScenario, server/playbooks/marrowgar.json, 10n and 25h alike, seed 1),
 * here all from one caster (himself, `.aura`), so the server's one-caster rules decide what stays.
 */
export const SETS: Readonly<Record<string, readonly number[]>> = {
  might: [48932], shout: [47436], "might+shout": [48932, 47436],
  brilliance: [43002], fel: [57567], "brilliance+fel": [43002, 57567],
  spirit: [48074], "spirit+fel": [48074, 57567],
  full: [48074, 48162, 48170, 43002, 57623, 48470, 20217, 63944, 68066, 48942, 63514, 34123, 57567, 55610, 24907, 50172],
};
/** His own visible auras, kept: Abomination's Might 53138 (talent), Frost Presence 48263 with 61261 and 57340, Undying Resolve 51915. */
export const OWN: readonly number[] = [53138, 48263, 61261, 57340, 51915];
const SELF = specOf("deathknight", "tank").self;

export const DUMMY_ENTRY = 31146;   // Heroic Training Dummy, level 83
export const DISTANCE = 10;         // inside Icy Touch's 20 yd and Faerie Fire's 30 yd
export const ICY_TOUCH = 49909;
export const MISERY = 33198;        // rank 3's debuff: SPELL_AURA_MOD_ATTACKER_SPELL_HIT_CHANCE 186, +3 (basePoints 2)
export const FAERIE_FIRE = 770;     // its 186 effect is 0 (basePoints −1) without the talent
export const IMPROVED_FAERIE_FIRE = 33602; // rank 3: ADD_FLAT_MODIFIER on Faerie Fire's 186 effect, +3, by spell family (whoever casts it)
/**
 * Valdris's spell hit auras per hit set (MagicSpellHitResult, Object.cpp l.3541–3621): base 83 against the level-83 dummy (l.3583–3585:
 * 94 − (3 − 2) · Rate.MissChanceMultiplier.TargetCreature 11), plus his rating's 7.3955 (m_modSpellHitChance), plus the caster's
 * SPELL_AURA_MOD_INCREASES_SPELL_PCT_TO_HIT 199 (l.3592–3593), plus the target's 186 (l.3600–3601, through the spell groups).
 * - capped: Virulence 49568 (SPELL_AURA_MOD_SPELL_HIT_CHANCE 55, +3) and Heroic Presence 28878 (55, +1): 11.3955. With Misery (+3) the
 *   hit chance is 97.39 % (2.60 % misses: irand(1, 10000) < 10000 − 9739); under both debuffs rule 3 keeps 2.60 %, adding would cap at
 *   100 % with no misses at all (Fable, 5 Dec: the cap method, here at level 83 since level 82's base is 94, l.3583–3584, not 88).
 * - faerie: Virulence and Balance of Power 33596 (199, +4): 14.3955 with 4 more in modHitChance. Faerie Fire alone at +3 caps (no
 *   misses); at 0 (the talent's mod not applied) it leaves 2.60 %. This shows the 3 % of Faerie Fire itself.
 */
export const HIT_AURAS = { capped: { learn: [49568], aura: [28878] }, faerie: { learn: [49568, 33596], aura: [] } } as const;
export const HIT_SETS: readonly { name: string; auras: keyof typeof HIT_AURAS; debuffs: readonly number[] }[] = [
  { name: "none", auras: "capped", debuffs: [] },
  { name: "misery", auras: "capped", debuffs: [MISERY] },
  { name: "both", auras: "capped", debuffs: [MISERY, FAERIE_FIRE] },
  { name: "faerie", auras: "faerie", debuffs: [FAERIE_FIRE] },
];
const HORN = 57623;

const fixture = (): Record<string, unknown> => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) as Record<string, unknown>
  : { key: "deathknight:tank", source: "AzerothCore reference server via the reference client (tools/parity-buffs.ts), without gems and enchants" });
const save = (part: string, value: unknown) => {
  const f = fixture(); f[part] = value; f["read"] = new Date().toISOString().slice(0, 10);
  writeFileSync(FILE, `${JSON.stringify(f, null, 1)}\n`);
};

// ------------------------------------------------------------------ the page

const state = (): { dummy?: string; bot?: string } => JSON.parse(String(lua("return ParityBuffs and ParityBuffs.state or '{}'")[0])) as { dummy?: string; bot?: string };
const store = (s: { dummy?: string; bot?: string }) => lua(`ParityBuffs = ParityBuffs or {} ParityBuffs.state = [==[${JSON.stringify(s)}]==]`);
async function clearTarget(): Promise<void> {
  lua("ClearTarget()");
  await sleep(300);
  if (guidOf("target") !== undefined) throw new Error("the target did not clear: a GM command would act on the selection");
}
/** GM commands on Valdris himself: the target cleared first (getSelectedUnit then answers the player). */
async function selfSay(commands: string[]): Promise<void> { await clearTarget(); say(commands); await sleep(700); }
/** The dummy targeted again (a click; lost clicks retried, NIGHT-REPORT S2b). */
async function targetDummy(dummy: string): Promise<void> {
  const want = BigInt(`0x${dummy}`);
  if (guidOf("target") === want) return;
  // TargetLastTarget after a cleared target (the GM commands on Valdris clear it); a click otherwise. Seen live (5 Dec): in Acherus
  // `click-unit` answered "not on the screen" for a dummy in plain view, so the first targeting may need a click in the pane.
  lua("TargetLastTarget()");
  await sleep(300);
  if (guidOf("target") === want) return;
  if (!await clickUnit(dummy)) throw new Error(`the dummy 0x${dummy} is not targeted`);
}
const visibleBuffs = (): number[] => readSheetStats().buffs;
const chatTail = (n: number): string => String(lua(`local f = DEFAULT_CHAT_FRAME local out = {} for i = math.max(1, f:GetNumMessages() - ${n - 1}), f:GetNumMessages() do out[#out+1] = (f:GetMessageInfo(i)) end return table.concat(out, '\\n')`)[0] ?? "");
/** The server's position (`.gps` with nothing selected): its "X: … Y: … Z: …" line (NIGHT-REPORT S3b: the client's position is not enough). */
async function serverPosition(): Promise<{ x: number; y: number } | undefined> {
  await clearTarget();
  say([".gps"]);
  await sleep(1500);
  const m = [...chatTail(8).matchAll(/X: (-?[\d.]+) Y: (-?[\d.]+)/g)].at(-1);
  return m ? { x: Number(m[1]), y: Number(m[2]) } : undefined;
}
/** Valdris with his own auras and self buffs and `ids` by `.aura`, nothing else visible. */
async function buffedWith(ids: readonly number[]): Promise<void> {
  const strays = visibleBuffs().filter((id) => !OWN.includes(id));
  if (strays.length) await selfSay(strays.map((id) => `.unaura ${id}`));
  await sleep(800);
  const held = visibleBuffs();
  const wanted = [...SELF.filter((id) => !held.includes(id)), ...ids];
  // One `.aura` per world update, in order: seen live (5 Dec), Blessing of Might and Battle Shout sent in one Lua call left the shout
  // (both created in one update, the target map applied after), one at a time the server keeps the might (rule 4's tie on the amount
  // and the mask goes to the longer duration, U l.4383–4392), and the might then the shout leaves the might.
  await clearTarget();
  for (const id of wanted) { say([`.aura ${id}`]); await sleep(600); }
  await sleep(1200);
}

// ------------------------------------------------------------------ the commands

async function setup(): Promise<void> {
  await selfSay([".gm off", ".cheat god off"]);
  // Where Valdris stands (S2b's captures: Acherus, map 609). Seen live (5 Dec): `.tele GMIsland` and `.tele Ironforge` from there moved
  // nothing and answered nothing (no SMSG_TRANSFER_PENDING), so the capture stays in Acherus; the server's position is recorded (.gps).
  const at = await serverPosition();
  if (!at) throw new Error("no .gps answer");
  // Improved Faerie Fire rank 3: its spell mod reaches Faerie Fire 770 by family (SpellInfo::IsAffectedBySpellMod), whoever casts it.
  if (lua(`return IsSpellKnown(${IMPROVED_FAERIE_FIRE})`)[0] !== 1) await selfSay([`.learn ${IMPROVED_FAERIE_FIRE}`]);
  const { guid, distance } = await placeDummy(DUMMY_ENTRY, DISTANCE);
  store({ ...state(), dummy: guid });
  console.log(JSON.stringify({ at, target: lua("return UnitName('target'), UnitLevel('target')"), dummy: guid, distance }));
}

async function sheets(): Promise<void> {
  const out: Record<string, unknown> = {};
  for (const [name, ids] of Object.entries(SETS)) {
    await buffedWith(ids);
    out[name] = { set: ids, ...readSheetStats() };
    console.log(name, JSON.stringify((out[name] as { buffs: number[] }).buffs));
  }
  await buffedWith([]);
  save("sheets", out);
}

/** Lua: the dummy's debuffs by spell id (UnitDebuff's 11th value). */
const debuffsOnTarget = (): number[] => String(lua("local t={} for i=1,40 do local n,_,_,_,_,_,_,_,_,_,id=UnitDebuff('target',i) if not n then break end t[#t+1]=id end return table.concat(t,',')")[0] ?? "").split(",").filter(Boolean).map(Number);
async function hit(): Promise<void> {
  const nFlag = process.argv.indexOf("--n");
  const n = nFlag > 0 ? Number(process.argv[nFlag + 1]) : 300;
  if (!Number.isInteger(n) || n <= 0 || n % 50 !== 0) throw new Error(`--n ${n}: a positive multiple of 50`);
  const s = state();
  if (!s.dummy) throw new Error("no dummy in the page's state: run setup");
  const me = playerGuid(), dummy = BigInt(`0x${s.dummy}`);
  await buffedWith([]);
  await selfSay([".cheat power on", ".cheat cooldown on"]);
  const out: Record<string, unknown> = { ...((fixture()["hit"] as Record<string, unknown> | undefined) ?? {}) };
  let auras: keyof typeof HIT_AURAS | undefined;
  for (const set of HIT_SETS) {
    if (out[set.name]) { console.log(`${set.name}: already captured`); continue; }
    if (auras !== set.auras) {
      // His spell hit auras for this hit set: the talents learnt (their passive auras) or unlearnt, the auras on (`.aura`) or off.
      const want = HIT_AURAS[set.auras];
      const learnt = Object.values(HIT_AURAS).flatMap((h) => [...h.learn]), auraIds = Object.values(HIT_AURAS).flatMap((h) => [...h.aura]);
      const known = (id: number) => lua(`return IsSpellKnown(${id})`)[0] === 1;
      const commands = [
        ...learnt.filter((id) => !(want.learn as readonly number[]).includes(id) && known(id)).map((id) => `.unlearn ${id}`),
        ...(want.learn as readonly number[]).filter((id) => !known(id)).map((id) => `.learn ${id}`),
        ...auraIds.filter((id) => !(want.aura as readonly number[]).includes(id)).map((id) => `.unaura ${id}`),
        ...(want.aura as readonly number[]).map((id) => `.aura ${id}`),
      ];
      await selfSay(commands);
      await sleep(1000);
      auras = set.auras;
    }
    let hits = 0, misses = 0;
    const other: Record<number, number> = {}, checks: number[][] = [];
    for (let done = 0; done < n; done += 50) {
      await targetDummy(s.dummy);
      // The dummy's debuffs before every batch (Misery lasts 24 s; a dummy that leaves combat may drop them): what is not wanted off,
      // Misery by `.aura` (the dummy its caster, its 3 from the record), Faerie Fire by Valdris's `.cast` (his talent's mod).
      for (const id of [MISERY, FAERIE_FIRE]) if (!set.debuffs.includes(id) && debuffsOnTarget().includes(id)) { say([`.unaura ${id}`]); await sleep(500); }
      if (set.debuffs.includes(MISERY)) { say([`.aura ${MISERY}`]); await sleep(600); }
      if (set.debuffs.includes(FAERIE_FIRE)) { say([`.cast ${FAERIE_FIRE}`]); await sleep(600); }
      const on = debuffsOnTarget();
      checks.push(on.filter((id) => id === MISERY || id === FAERIE_FIRE));
      for (const id of set.debuffs) if (!on.includes(id)) throw new Error(`${set.name}: the dummy lacks ${id} before the batch (UnitDebuff: ${on.join(" ")})`);
      for (const id of [MISERY, FAERIE_FIRE]) if (!set.debuffs.includes(id) && on.includes(id)) throw new Error(`${set.name}: the dummy still holds ${id}`);
      markPackets();
      // One GM `.cast` per agent call (about 0.15 s apart, more than a world update: a second `.cast` while the first is still the
      // current spell would fail with SPELL_FAILED_SPELL_IN_PROGRESS). Not from the page's OnUpdate: seen live (5 Dec), the page in
      // the background runs at 1 frame a second, and Misery lasts 24 s.
      for (let i = 0; i < 50; i++) say([`.cast ${ICY_TOUCH}`]);
      await sleep(1500);
      for (const p of packetsOf(["SMSG_SPELL_GO"])) {
        const go = decodeSpellGo(p.hex);
        if (go.spell !== ICY_TOUCH || go.caster !== me) continue;
        if (go.hits.includes(dummy)) hits++;
        for (const m of go.misses) if (m.guid === dummy) { if (m.reason === 1) misses++; else other[m.reason] = (other[m.reason] ?? 0) + 1; }
      }
    }
    out[set.name] = { auras: set.auras, debuffs: set.debuffs, hits, misses, otherMisses: other, debuffChecks: checks };
    console.log(set.name, JSON.stringify({ hits, misses, other }));
    save("hit", { ...out, level: 83, levelSource: "creature_template 31146: minlevel = maxlevel 83, rank 3 (the client's UnitLevel shows -1, ??)", castsPerSet: n, spellHitRating: Number(lua("return GetCombatRatingBonus(CR_HIT_SPELL)")[0]), hitAuras: HIT_AURAS });
  }
  await selfSay([".cheat power off", ".cheat cooldown off"]);
}

async function bot(): Promise<void> {
  const before = Number(lua("return GetNumPartyMembers()")[0]);
  if (before === 0) {
    await selfSay([".playerbots bot addclass dk"]);
    await sleep(8000);
    // Seen live (5 Dec): the bot (Kalexand) logged in and greeted, but PB's queued GroupInviteOperation (PlayerbotMgr.cpp l.612–616)
    // made no group; an invite by name (InviteUnit, CMSG_GROUP_INVITE) the bot accepts.
    const greeted = [...chatTail(8).matchAll(/\|Hplayer:([^:]+):/g)].at(-1)?.[1];
    if (Number(lua("return GetNumPartyMembers()")[0]) < 1 && greeted) { lua(`InviteUnit(${JSON.stringify(greeted)})`); await sleep(5000); }
    if (Number(lua("return GetNumPartyMembers()")[0]) < 1) throw new Error(`no party member after addclass; chat: ${chatTail(6)}`);
  }
  const name = String(lua("return UnitName('party1')")[0]);
  const whisper = async (t: string) => { lua(`SendChatMessage(${JSON.stringify(t)}, "WHISPER", nil, ${JSON.stringify(name)})`); await sleep(900); };
  // One whisper per call (NIGHT-REPORT S3b: of three in one Lua call a bot took only the last).
  await whisper("co +passive"); await whisper("nc +passive"); await whisper("summon"); await sleep(5000);
  // Within 20 yd and on his floor: seen live (5 Dec), the bot's "summon" put it 260 yd below Acherus's floor (the objects' distance is
  // flat); a GM `.summon` brought it up.
  const near = () => {
    const z = (agent(["state"]) as { player: { position: { z: number } } }).player.position.z;
    return (agent(["objects", "--limit", "500"]) as { objects: { guid: string; distance?: number; at?: [number, number, number] }[] }).objects
      .some((o) => BigInt(`0x${o.guid}`) === guidOf("party1") && (o.distance ?? Infinity) <= 20 && Math.abs((o.at?.[2] ?? -1e9) - z) < 5);
  };
  if (!near()) { await selfSay([`.summon ${name}`]); await sleep(5000); }
  if (!near()) throw new Error(`the bot ${name} is not within 20 yd after summon`);
  await whisper("stay");
  store({ ...state(), bot: name });
  console.log(JSON.stringify({ bot: name, cls: lua("return select(2, UnitClass('party1'))")[0] }));
}

async function horn(): Promise<void> {
  const s = state();
  if (!s.bot) throw new Error("no bot in the page's state: run bot");
  await buffedWith([]);
  const z = (agent(["state"]) as { player: { position: { z: number } } }).player.position.z;
  const bz = (agent(["objects", "--limit", "500"]) as { objects: { guid: string; at?: [number, number, number] }[] }).objects.find((o) => BigInt(`0x${o.guid}`) === guidOf("party1"))?.at?.[2];
  if (bz === undefined || Math.abs(bz - z) > 5) throw new Error(`the bot is not on Valdris's floor (z ${bz} against ${z}): run bot`);
  const before = readSheetStats();
  if (before.buffs.includes(HORN)) throw new Error("Horn of Winter is still on Valdris");
  // The bot casts it at itself (cs_cast.cpp l.162–181: the selected unit casts at itself), its party within 30 yd.
  for (let i = 0; i < 3 && String(lua("return UnitName('target')")[0]) !== s.bot; i++) { lua("TargetUnit('party1')"); await sleep(400); }
  if (String(lua("return UnitName('target')")[0]) !== s.bot) throw new Error(`the bot ${s.bot} is not targeted`);
  say([`.cast self ${HORN}`]);
  await sleep(1500);
  const botHas = lua(`for i=1,40 do local n,_,_,_,_,_,_,c,_,_,id=UnitBuff('party1',i) if not n then break end if id==${HORN} then return true end end return false`)[0] === true;
  await clearTarget();
  const after = readSheetStats();
  const caster = lua(`for i=1,40 do local n,_,_,_,_,_,_,c,_,_,id=UnitBuff('player',i) if not n then break end if id==${HORN} then return c end end return nil`)[0];
  save("horn", { bot: s.bot, botHolds: botHas, held: after.buffs.includes(HORN), caster: caster ?? null,
    strengthBefore: before.stats["stat1"], strengthAfter: after.stats["stat1"], agilityBefore: before.stats["stat2"], agilityAfter: after.stats["stat2"],
    buffsBefore: before.buffs, buffsAfter: after.buffs });
  console.log(JSON.stringify(fixture()["horn"]));
}

async function done(): Promise<void> {
  const s = state();
  if (s.dummy) {
    // removeDummy's click first; in Acherus `click-unit` refused a dummy in plain view, so the targeting falls back to TargetLastTarget.
    try { await removeDummy(s.dummy); } catch {
      await targetDummy(s.dummy);
      if (guidOf("target") !== BigInt(`0x${s.dummy}`)) throw new Error(`the target is not the dummy 0x${s.dummy}: not deleting`);
      say([".npc delete"]);
    }
    await sleep(1000);
  }
  if (s.bot) { await selfSay([`.playerbots bot remove ${s.bot}`]); await sleep(2000); }
  await selfSay([".cheat power off", ".cheat cooldown off", `.unlearn ${IMPROVED_FAERIE_FIRE}`, ...HIT_AURAS.faerie.learn.map((id) => `.unlearn ${id}`), ...HIT_AURAS.capped.aura.map((id) => `.unaura ${id}`)]);
  await buffedWith([]);
  store({});
  console.log(JSON.stringify({ party: lua("return GetNumPartyMembers()")[0], buffs: visibleBuffs() }));
}

if (import.meta.main) {
  const commands: Record<string, () => Promise<void>> = { setup, sheets, hit, bot, horn, done };
  const run = commands[process.argv[2] ?? ""];
  if (!run) throw new Error("usage: node tools/parity-buffs.ts setup|sheets|hit|bot|horn|done");
  await run();
}
