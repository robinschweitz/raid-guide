// The ICC zone buff (17 Dec 2026): Strength of Wrynn on the Alliance's players, Hellscream's Warsong on the Horde's, a server profile's
// value (World.profile). Its effects are the rank's (character/specs.ts STRENGTH_OF_WRYNN, HELLSCREAMS_WARSONG): the maximum health
// (MOD_INCREASE_HEALTH_PERCENT, character/held.ts on a runner, petSheet.ts on a pet), the damage done (MOD_DAMAGE_PERCENT_DONE of all
// schools: the weapons' TOTAL_PCT through held.ts, damage.ts pctDone and melee.ts for the rest) and the healing done
// (MOD_HEALING_DONE_PERCENT: heal.ts pctHealingDone).
//
// AzerothCore (.pb-build, read 17 Dec 2026):
// - the ranks: the config's ICC.Buff.Alliance and ICC.Buff.Horde (WorldConfig.cpp l.657–658, defaults 73828 and 73822) become two
//   spell_area rows of area 4812 with ICC_RACEMASK_ALLIANCE 1101 / ICC_RACEMASK_HORDE 690 (SpellMgr.h l.520–522), autocast
//   (SpellMgr.cpp l.3037–3058);
// - a player: InstanceScript OnPlayerEnter casts the rank of its race mask that holds MOD_INCREASE_HEALTH_PERCENT on it
//   (instance_icecrown_citadel.cpp l.370–383, IsBuffAvailable true from l.292), as the spell_area's autocast does at its zone and area
//   update (Player::UpdateZoneDependentAuras and UpdateAreaDependentAuras, PlayerUpdates.cpp l.1876–1888, l.1929–1937): here at the run's build, the raid standing in ICC;
// - a pet (class Pet: a hunter's, a warlock's demon): Pet::AddToWorld adds its owner's rank to it (Pet.cpp l.84–95): here when
//   casters.ts enableCompanion summons it;
// - a guardian (TempSummon of a player: the Shadowfiend, the treants, Army of the Dead's ghouls) and a totem: none. OnCreatureCreate's
//   branch for them (l.388–399) asks creature->CanHaveThreatList(), and ThreatManager::CanHaveThreatList (ThreatManager.cpp l.189–214,
//   cached by Initialize at the end of Creature::InitEntry, Creature.cpp l.580, before Creature::AddToWorld's OnCreatureCreate l.333) is false for a pet, a
//   totem and a player's minion or guardian (l.199–207), so Unit::CanHaveThreatList (Unit.cpp l.11248–11263) is too;
// - the death: the ranks carry SPELL_ATTR3_ALLOW_AURA_WHILE_DEAD (Spell.dbc AttributesEx3 0x00100000), so RemoveAllAurasOnDeath
//   (U l.5423–5444; combat.ts kill) keeps it, and a resurrection's UpdateZone (P l.4614–4617) finds it held (HasAura, PlayerUpdates.cpp l.1886, l.1936).
// Rising Gods (tools/uwu-icc-buff.ts on the cached logs, 17 Dec 2026): no removal at any of 60 in-fight deaths and no application after any of
// the 60 battle resurrections, as AzerothCore; the guardians are not in the logs' answers (no player is the source or target of the buff's
// rows on them).
// Only a runner player (spells/state.ts casterState) and a pet take it here: a model bot's sheet does not fold a held aura (docs/GAPS.md).

import type { ServerProfile, Unit, World } from "./types.ts";
import { HELLSCREAMS_WARSONG, STRENGTH_OF_WRYNN } from "./character/specs.ts";
import { applyAura } from "./spells/auras.ts";
import { spellInfo } from "./spells/data.ts";
import { casterState } from "./spells/state.ts";
import { unitRng } from "./rng.ts";

/** ICC_RACEMASK_ALLIANCE and ICC_RACEMASK_HORDE (SpellMgr.h l.521–522): the races' bits, 1 << (race − 1) (Player::getRaceMask). */
export const ICC_RACEMASK_ALLIANCE = 1101, ICC_RACEMASK_HORDE = 690;

/**
 * The buff's percent by server profile and mode.
 * - "azerothcore": the reference server's own setting, ICC.Buff.Alliance = 73828 and ICC.Buff.Horde = 73822 (30 %): the container
 *   wotlk-browser-ac-worldserver's /azerothcore/env/dist/etc/worldserver.conf l.4739–4740, its log ">> Using ICC Buff Alliance: 73828",
 *   ">> Using ICC Buff Horde: 73822"; the source's defaults are the same (WorldConfig.cpp l.657–658). One setting for every mode.
 * - "rising-gods": 30 % in normal, 15 % in heroic [measured; Fable, 17 Dec 2026]: counted over the rows that put the buff ON
 *   (tools/uwu-icc-buff.ts), normal 30 % in 46 of 51, heroic 15 % in 74 of 74. The rows that take it off (every player at once, the ranks'
 *   AURA_INTERRUPT_FLAG_CHANGE_MAP, SpellDefines.h l.70: a difficulty switch is a map change) are not counted: they name the rank of the
 *   previous map's mode. The 5 normal rows at 15 % are open (docs/GAPS.md: leftovers of a preceding heroic kill?).
 */
export const ICC_BUFF_PERCENT: Readonly<Record<ServerProfile, { normal: number; heroic: number }>> = {
  azerothcore: { normal: 30, heroic: 30 },
  "rising-gods": { normal: 30, heroic: 15 },
};

/** The ranks a run in ICC gives (World.iccBuff), from its profile and mode. */
export function iccBuffOf(profile: ServerProfile, difficulty: World["difficulty"]): { alliance: number; horde: number } {
  const percent = ICC_BUFF_PERCENT[profile][difficulty.endsWith("h") ? "heroic" : "normal"];
  const alliance = STRENGTH_OF_WRYNN[percent], horde = HELLSCREAMS_WARSONG[percent];
  if (alliance === undefined || horde === undefined) throw new Error(`the ICC buff of ${percent} %: no such rank`);
  return { alliance, horde };
}

/** The rank whose race mask holds the player's race (the spell_area rows' raceMask & getRaceMask, l.374). */
export function iccBuffFor(world: World, player: Unit): number {
  const buff = world.iccBuff;
  if (!buff) throw new Error(`${player.name}: no ICC buff in this run`);
  const race = player.sheet?.input.race;
  if (!race) throw new Error(`${player.name}: the ICC buff needs the player's race (its sheet)`);
  const mask = 1 << (race - 1);
  if (mask & ICC_RACEMASK_ALLIANCE) return buff.alliance;
  if (mask & ICC_RACEMASK_HORDE) return buff.horde;
  throw new Error(`${player.name}: race ${race} is in neither ICC race mask`);
}

/** Puts the rank on the unit as its own aura (CastSpell(player, id, true) on a player, AddAura(id, pet) on a pet), unless it holds it. */
function put(world: World, unit: Unit, spell: number, at: number): void {
  if (unit.auras.some((a) => a.spell === spell)) return;
  applyAura(world, unit, unit, spellInfo(spell), at, unitRng(world, unit));
}

/** OnPlayerEnter (instance_icecrown_citadel.cpp l.370–383): every runner player of the run takes its race's rank. */
export function applyIccBuffToPlayers(world: World, at: number): void {
  if (!world.iccBuff) return;
  for (const unit of world.units) if (unit.kind === "player" && casterState(unit)) put(world, unit, iccBuffFor(world, unit), at);
}

/** Pet::AddToWorld (Pet.cpp l.84–95): a player's pet takes its owner's rank. */
export function applyIccBuffToPet(world: World, pet: Unit, at: number): void {
  if (!world.iccBuff) return;
  const owner = pet.owner === undefined ? undefined : world.units[pet.owner];
  if (!owner || owner.kind !== "player") return;
  put(world, pet, iccBuffFor(world, owner), at);
}

