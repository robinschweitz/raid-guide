// The words of the boss timers and the threat meter: ours, in both languages. {x} a spell's name, %s the players, %n a number.

import type { BarDef, CallDef, ShoutDef } from "../../engine/alerts.ts";
import type { ClientLocale } from "../../locale/ClientLocale.ts";

export interface ModLabels {
  bars: Record<BarDef["kind"], string>; calls: Record<CallDef["kind"], string>; shouts: Record<ShoutDef["kind"], string>;
  /** Berserk's warnings: %n minutes or seconds. */
  minutes: string; seconds: string; someone: string; pull: string; now: string; you: string; range: string;
  threat: { name: string; percent: string; tps: string; pull: string; none: string; warn: string };
  timerPage: {
    title: string; hint: string; show: string; sounds: string; scale: string; moveHint: string; back: string; entries: string; entriesHint: string; bars: string; calls: string; shouts: string; range: string; usual: string; none: string;
    pieces: { bars: string; big: string; calls: string; shouts: string; range: string };
  };
  threatPage: { title: string; hint: string; show: string; sounds: string; scale: string; rows: string; moveHint: string; back: string };
}

export const MOD_LABELS: Record<ClientLocale, ModLabels> = {
  enGB: {
    bars: { cd: "{x} CD", next: "{x}", cast: "Cast: {x}", active: "{x} active", target: "{x}: %s" },
    calls: { now: "{x}", cast: "{x} in %n s", on: "{x} on %s", soon: "{x} soon", before: "{x} in %n s", phase: "Phase %n" },
    shouts: { now: "{x}!", dispel: "Dispel {x}!", interrupt: "Interrupt {x}!", you: "{x} on you!", on: "{x} on %s", near: "{x} next to you!", move: "{x} – move out!", run: "{x} – run away!", stack: "%n × {x} on you!" },
    minutes: "{x} in %n min", seconds: "{x} in %n s", someone: "someone", pull: "Pull", now: "Pull now!", you: "you", range: "Closer than %n yd",
    threat: { name: "Name", percent: "Threat [%]", tps: "TPS", pull: "Pull aggro", none: "Threat", warn: "Careful: %n % threat!" },
    timerPage: {
      title: "Boss timers (DBM)", hint: "Bars, warnings and alarms as Deadly Boss Mods shows them, for every boss here. They go by what happens in the fight, like the addon.",
      show: "Show boss timers", sounds: "With sounds", scale: "Size", moveHint: "While this page is open, everything shows with examples. Drag it where you want it.", back: "All back to their places",
      entries: "For this boss", entriesHint: "What does not concern your role is off at first, as in DBM.", bars: "Bars", calls: "Warnings", shouts: "Alarms for you", range: "List of players too near (%n yd)", usual: "Reset this boss", none: "This boss has none.",
      pieces: { bars: "Bars", big: "Bars about to run out", calls: "Warnings", shouts: "Alarms for you", range: "Who is too near" },
    },
    threatPage: {
      title: "Threat (Omen)", hint: "Who has how much threat on your target, as Omen shows it. The red bar is where you would pull it off the tank.",
      show: "Show threat", sounds: "Warn me above 90 %", scale: "Size", rows: "Rows", moveHint: "While this page is open, the meter shows an example. Drag it where you want it.", back: "Back to its place",
    },
  },
  deDE: {
    bars: { cd: "{x} CD", next: "{x}", cast: "Zauber: {x}", active: "{x} aktiv", target: "{x}: %s" },
    calls: { now: "{x}", cast: "{x} in %n s", on: "{x} auf %s", soon: "Gleich {x}", before: "{x} in %n s", phase: "Phase %n" },
    shouts: { now: "{x}!", dispel: "{x} entfernen!", interrupt: "{x} unterbrechen!", you: "{x} auf dir!", on: "{x} auf %s", near: "{x} neben dir!", move: "{x} – geh raus!", run: "{x} – lauf weg!", stack: "%n × {x} auf dir!" },
    minutes: "{x} in %n min", seconds: "{x} in %n s", someone: "jemand", pull: "Pull", now: "Jetzt Pull!", you: "dir", range: "Näher als %n m",
    threat: { name: "Name", percent: "Bedrohung [%]", tps: "BPS", pull: "Aggro ziehen", none: "Bedrohung", warn: "Vorsicht: %n % Bedrohung!" },
    timerPage: {
      title: "Boss-Timer (DBM)", hint: "Balken, Warnungen und Alarme, wie Deadly Boss Mods sie zeigt, für jeden Boss hier. Sie richten sich nach dem, was im Kampf passiert, wie das Addon.",
      show: "Boss-Timer anzeigen", sounds: "Mit Geräuschen", scale: "Größe", moveHint: "Solange diese Seite offen ist, siehst du alles mit Beispielen. Zieh es dorthin, wo du es haben willst.", back: "Alles zurück an seinen Platz",
      entries: "Für diesen Boss", entriesHint: "Was deine Rolle nicht betrifft, ist wie bei DBM zuerst aus.", bars: "Balken", calls: "Warnungen", shouts: "Alarme für dich", range: "Liste der Spieler, die zu nah stehen (%n m)", usual: "Diesen Boss zurücksetzen", none: "Dieser Boss hat keine.",
      pieces: { bars: "Balken", big: "Balken, die gleich ablaufen", calls: "Warnungen", shouts: "Alarme für dich", range: "Wer zu nah steht" },
    },
    threatPage: {
      title: "Bedrohung (Omen)", hint: "Wer wie viel Bedrohung bei deinem Ziel hat, wie Omen es zeigt. Beim roten Balken würdest du es vom Tank wegziehen.",
      show: "Bedrohung anzeigen", sounds: "Ab 90 % warnen", scale: "Größe", rows: "Zeilen", moveHint: "Solange diese Seite offen ist, siehst du ein Beispiel. Zieh es dorthin, wo du es haben willst.", back: "Zurück an seinen Platz",
    },
  },
};

/** The game's names, in the page's language. */
export interface Names { spell(id: number): string; unit(entry: number): string }

/** An entry's words: its own or its kind's, with the spell's name in it; %s and %n stay. */
export function entryWords(locale: ClientLocale, kind: "bars" | "calls" | "shouts", def: BarDef | CallDef | ShoutDef, names: Names): string {
  const own = def.label?.[locale];
  if (own) return own.replace(/\{(spell|unit):(\d+)\}/g, (_, of: "spell" | "unit", id: string) => names[of](Number(id)));
  const words = MOD_LABELS[locale][kind] as Record<string, string>;
  return words[def.kind]!.replace("{x}", names.spell(def.spell));
}
/** Every spell a boss's entries name. */
export const spellsOf = (defs: Iterable<BarDef | CallDef | ShoutDef>): number[] => {
  const ids = new Set<number>();
  for (const def of defs) { ids.add(def.spell); for (const words of Object.values(def.label ?? {})) for (const m of words.matchAll(/\{spell:(\d+)\}/g)) ids.add(Number(m[1])); }
  return [...ids];
};
