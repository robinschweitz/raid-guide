// Names in our own words with game names inside them: "{spell:69076}" is a spell's name from Spell.dbc,
// "{unit:36619}" a creature's from AzerothCore's creature_template_locale (decision 9: game text from
// game data). The pages fill them in the reader's language; a name not loaded is an error, never the
// placeholder (decision 10).

import type { BossModule } from "./boss.ts";
import type { Words } from "./playbook.ts";
import type { ClientLocale } from "../locale/ClientLocale.ts";

export interface GameNameLookup {
  spell(id: number): string;
  creature(entry: number): string;
}

const PLACEHOLDER = /\{(spell|unit):(\d+)\}/g;

export function fillNames(text: string, names: GameNameLookup): string {
  return text.replace(PLACEHOLDER, (_all: string, kind: string, id: string) => (kind === "spell" ? names.spell(Number(id)) : names.creature(Number(id))));
}

/** A creature's name from the module's texts; a missing one is an error. */
export function creatureName(module: BossModule, entry: number, locale: ClientLocale): string {
  const name = module.texts.names[String(entry)]?.[locale];
  if (!name) throw new Error(`boss module "${module.id}" has no name for creature ${entry} in ${locale}`);
  return name;
}

/** What a fight is called in the lists: its encounter's name, else its boss's. */
export const encounterName = (module: BossModule, locale: ClientLocale): string => module.texts.encounter?.[locale] ?? creatureName(module, module.units["boss"]!.entry, locale);

/** Every one of our words a module carries, with a path for the locale test. */
export function moduleWords(module: BossModule): { path: string; words: Words }[] {
  const all: { path: string; words: Words }[] = [];
  for (const t of module.triggers) all.push({ path: `triggers.${t.id}`, words: t.label });
  for (const [id, m] of Object.entries(module.mechanics)) all.push({ path: `mechanics.${id}`, words: m.label });
  for (const [id, r] of Object.entries(module.reactions)) all.push({ path: `reactions.${id}`, words: r.label });
  for (const s of module.starts) if (s.label && "words" in s.label) all.push({ path: `starts.${s.id}`, words: s.label.words });
  module.room.lines.forEach((line, i) => all.push({ path: `room.lines.${i}`, words: line.label }));
  (module.fixed ?? []).forEach(({ enGB, deDE }, i) => all.push({ path: `fixed.${i}`, words: { enGB, deDE } }));
  (module.chapters ?? []).forEach((c) => all.push({ path: `chapters.${c.id}`, words: c.label }));
  for (const c of module.checks) all.push({ path: `checks.${c.id}`, words: c.label });
  for (const [entry, words] of Object.entries(module.texts.names)) all.push({ path: `texts.names.${entry}`, words });
  return all;
}

/** The spells whose names (and icons) a module's pages load: casts, HUD spells, icons, starts and every {spell:…}. */
export function spellsNamed(module: BossModule): number[] {
  const ids = new Set<number>([...module.show.casts, ...module.show.hud, ...Object.values(module.show.icons), ...module.show.zones]);
  for (const s of module.starts) if (s.label && "spell" in s.label) ids.add(s.label.spell);
  for (const { words } of moduleWords(module))
    for (const text of Object.values(words)) for (const m of text.matchAll(PLACEHOLDER)) if (m[1] === "spell") ids.add(Number(m[2]));
  return [...ids];
}
