// What a fight sounds like on both pages: each room's ambience and music, and what the stream tells (lines, a scene's sounds and music, deaths).
// The spells' kits and the swings reach Sounds through the view's own hooks (SpellVisuals.began, WorldView.swingBegan).
//
// The rooms (RoomDef.sounds of each boss module: SoundAmbience.dbc, ZoneMusic.dbc ids) by the smallest group of the citadel's building around each boss's place, as WMOAreaTable.dbc
// names them (fields 6 and 7): the lower spire 5603 (groups 26277, 26627, 26629), the upper 5645 (26481, 26471, 26479, 26527, 28411, 26454,
// 26457), Frostmourne 5642 (28388). A group without ambience takes its building's (group -1) [I]. The gunships and the Ruby Sanctum stand in
// no such group: AreaTable.dbc 4812 and 4987 (fields 7 and 8). The Frozen Throne has neither.

import type { BossModule } from "../engine/boss.ts";
import type { StreamEvent } from "../engine/stream.ts";
import type { ClientLocale } from "../locale/ClientLocale.ts";
import type { Sounds } from "../world/Sounds.ts";

/** The room one hears: the fight's, or that of its other place. */
export function enterRoom(sounds: Sounds, module: BossModule, realm: string | undefined): void {
  const room = module.room.sounds, here = (realm !== undefined ? room?.realms?.[realm] : undefined) ?? room;
  sounds.room(here?.ambience ?? 0, here?.music ?? 0);
}

/** The voices of a module's lines, to have them ready. */
export const voices = (module: BossModule): number[] => [...new Set(module.texts.yells.map((t) => t.sound).filter((id) => id > 0))];

/** Whether a spell is the fight's own, not one of the raid's classes. */
export function foreignTo(module: BossModule): (spell: number) => boolean { const own = new Set(Object.values(module.spells)); return (spell) => own.has(spell); }

/** What a voice says, by its sound. */
export const lineOf = (module: BossModule, locale: ClientLocale) => (sound: number): string | undefined => module.texts.yells.find((t) => t.sound === sound)?.[locale];

/** The script's music after the events before index `to` (0 none). */
export function musicAt(events: readonly StreamEvent[], to: number): number {
  for (let i = to - 1; i >= 0; i--) { const e = events[i]!; if (e.e === "music") return e.sound; }
  return 0;
}

/** Whether a unit attacked nobody before the event at `at`: only then a creature cries out at whom it turns on (SMSG_AI_REACTION, Unit.cpp l.7238–7241). */
function idle(events: readonly StreamEvent[], at: number, unit: number): boolean {
  for (let i = at - 1; i >= 0; i--) { const e = events[i]!; if (e.e === "target" && e.unit === unit) return e.target === null; }
  return true;
}

/** Plays what the events from index `from` to before `to` sound like; `lines`: the creatures' lines too (the training's HUD speaks them itself). */
export function playSounds(sounds: Sounds, module: BossModule, events: readonly StreamEvent[], from: number, to: number, guid: (id: number) => bigint,
  lines?: (unit: number) => number | undefined): void {
  for (let i = from; i < to; i++) {
    const e = events[i]!;
    if (e.e === "sound") sounds.play(e.sound, guid(e.unit));
    else if (e.e === "music") sounds.script(e.sound);
    else if (e.e === "death") sounds.falls(guid(e.unit));
    else if (e.e === "target" && e.target !== null && idle(events, i, e.unit)) sounds.fights(guid(e.unit));
    else if (e.e === "say" && lines) {
      const entry = lines(e.unit), group = module.texts.yells.filter((t) => t.creature === entry && t.group === e.text);
      const sound = group.length ? group[Math.floor(e.t / 50) % group.length]!.sound : 0;
      // SMSG_PLAY_SOUND, without a place (CreatureTextMgr::SendSound).
      if (sound) sounds.play(sound, undefined, "speech");
    }
  }
}
