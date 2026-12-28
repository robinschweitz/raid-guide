// The setup window's labels: our own, enGB and deDE (listed in docs/BROWSER-TEXT.md). %b a bar, %n a number, %k a key, %c a command, %l a line, %w a word.

import type { ClientLocale } from "../locale/ClientLocale.ts";
import type { Lack, Problem } from "./auras/model.ts";

export interface SetupLabels {
  open: string; title: string; close: string; bars: string; keys: string; macros: string; feel: string; sure: string; remove: string;
  barsHint: string; spells: string; noMacros: string; resetBars: string; emptyBars: string; bar: string; button: string; bound: string; wasBound: string; browserKey: string;
  keysHint: string; press: string; unbind: string; training: string; resetKeys: string; importKeys: string; importKeysWhere: string; importedKeys: string; importNone: string;
  macrosHint: string; newMacro: string; newName: string; importMacros: string; importMacrosWhere: string; importedMacros: string; letters: string;
  problems: Record<"command" | "spell" | "condition", string>;
  mouseSpeed: string; follow: string; full: string; leaveFull: string; fullHint: string;
}

export const SETUP_LABELS: Record<ClientLocale, SetupLabels> = {
  enGB: {
    open: "Keys & bars", title: "Your keys, bars and macros", close: "Close", bars: "Bars", keys: "Keys", macros: "Macros", feel: "Mouse & camera", sure: "Really?", remove: "Delete",
    barsHint: "Drag a spell or macro onto a button below. Point at a button and press a key to bind it. A right click empties a button.",
    spells: "Spells", noMacros: "No macros yet. Write or import them on the Macros page.", resetBars: "Back to the default bars", emptyBars: "Empty all bars", bar: "Bar %b", button: "Bar %b, button %n",
    bound: "%k is now: %c.", wasBound: "Before, it was: %c.", browserKey: "The browser takes this key for itself, unless you play in full screen.",
    keysHint: "Press + and then the key. The mouse wheel and the extra mouse buttons work too.", press: "Press a key …", unbind: "Free this key", training: "Training", resetKeys: "Back to the default keys",
    importKeys: "Import keys from WoW …", importKeysWhere: "The file is bindings-cache.wtf in WTF\\Account\\<your account> (or in the character's folder there).",
    importedKeys: "%n keys taken over. Not in the training: %l.", importNone: "Nothing to take over was found in this file.",
    macrosHint: "Macros work as in WoW: /cast, /castsequence, /focus, /stopcasting, conditions such as [@mouseover,help] or [mod:shift]. Drag them onto a button on the Bars page.",
    newMacro: "New macro", newName: "New", importMacros: "Import macros from WoW …", importMacrosWhere: "The file is macros-cache.txt in WTF\\Account\\<your account> (or in the character's folder there).",
    importedMacros: "%n macros added.", letters: "%n of %m characters",
    problems: { command: "Line %l: %w does nothing in the training.", spell: "Line %l: this character does not have \"%w\" here.", condition: "Line %l: the condition \"%w\" is not known here and never holds." },
    mouseSpeed: "Mouse speed", follow: "The camera turns back behind you as you move", full: "Full screen", leaveFull: "Leave full screen",
    fullHint: "In full screen, keys such as Ctrl+W reach the game instead of the browser (Chrome and Edge).",
  },
  deDE: {
    open: "Tasten & Leisten", title: "Deine Tasten, Leisten und Makros", close: "Schließen", bars: "Leisten", keys: "Tasten", macros: "Makros", feel: "Maus & Kamera", sure: "Wirklich?", remove: "Löschen",
    barsHint: "Zieh einen Zauber oder ein Makro unten auf einen Knopf. Zeig auf einen Knopf und drück eine Taste, um sie zu belegen. Ein Rechtsklick leert den Knopf.",
    spells: "Zauber", noMacros: "Noch keine Makros. Auf der Seite „Makros“ kannst du sie schreiben oder importieren.", resetBars: "Zurück zu den Standardleisten", emptyBars: "Alle Leisten leeren", bar: "Leiste %b", button: "Leiste %b, Knopf %n",
    bound: "%k ist jetzt: %c.", wasBound: "Vorher war es: %c.", browserKey: "Diese Taste behält der Browser für sich, außer du spielst im Vollbild.",
    keysHint: "Drück + und dann die Taste. Mausrad und Zusatztasten der Maus gehen auch.", press: "Taste drücken …", unbind: "Taste freigeben", training: "Training", resetKeys: "Zurück zu den Standardtasten",
    importKeys: "Tasten aus WoW importieren …", importKeysWhere: "Die Datei heißt bindings-cache.wtf und liegt in WTF\\Account\\<dein Account> (oder dort im Ordner des Charakters).",
    importedKeys: "%n Tasten übernommen. Nicht im Training vorhanden: %l.", importNone: "In dieser Datei war nichts zum Übernehmen.",
    macrosHint: "Makros funktionieren wie in WoW: /wirken, /cast, /castsequence, /fokus, /stoppwirken, Bedingungen wie [@mouseover,help] oder [mod:shift]. Auf der Seite „Leisten“ ziehst du sie auf einen Knopf.",
    newMacro: "Neues Makro", newName: "Neu", importMacros: "Makros aus WoW importieren …", importMacrosWhere: "Die Datei heißt macros-cache.txt und liegt in WTF\\Account\\<dein Account> (oder dort im Ordner des Charakters).",
    importedMacros: "%n Makros hinzugefügt.", letters: "%n von %m Zeichen",
    problems: { command: "Zeile %l: %w bewirkt im Training nichts.", spell: "Zeile %l: „%w“ hat dieser Charakter hier nicht.", condition: "Zeile %l: Die Bedingung „%w“ kennt das Training nicht, sie trifft nie zu." },
    mouseSpeed: "Mausgeschwindigkeit", follow: "Die Kamera dreht sich beim Laufen wieder hinter dich", full: "Vollbild", leaveFull: "Vollbild verlassen",
    fullHint: "Im Vollbild kommen Tasten wie Strg+W im Spiel an statt im Browser (Chrome und Edge).",
  },
};

/** The WeakAuras' page. %n a number, %m another. */
export interface AuraLabels {
  title: string; hint: string; file: string; where: string; paste: string; take: string; taken: string; none: string; full: string; show: string; scale: string; scaleHint: string; moveHint: string; back: string; remove: string; sure: string;
  works: string; off: string; problems: Record<Problem, string>; lacks: Record<Lack, string>;
}
export const AURA_LABELS: Record<ClientLocale, AuraLabels> = {
  enGB: {
    title: "WeakAuras", hint: "Bring your WeakAuras from WoW: the addon's file, or the text of an export (from the game or wago.io).", file: "Import the WeakAuras file …",
    where: "The file is WeakAuras.lua in WTF\\Account\\<your account>\\SavedVariables.", paste: "Paste an export here: !WA:2!…", take: "Import", taken: "%n auras imported. %m of them work here.", none: "This is no WeakAuras file or export (!WA:2!…).",
    full: "The browser has no room for so many auras. Remove some first.", show: "Show WeakAuras", scale: "Size", scaleHint: "100 % is WoW without its own UI scale. Set the UI scale you play with there, and everything lies as you know it.",
    moveHint: "While this page is open, all auras switched on show with made-up values. Drag them where you want them.", back: "Back to its place", remove: "Remove", sure: "Really?", works: "%n of %m work here",
    off: "Auras set to \"never load\" in WoW are off here too. Tick them to use them.",
    problems: { custom: "needs its own Lua code, which does not run here", region: "a kind of display the training does not have", trigger: "a trigger the training does not have", load: "loads only under a condition the training does not know" },
    lacks: { text: "without its text made by Lua", condition: "without a condition made by Lua", picture: "with the spell's icon in place of the addon's picture" },
  },
  deDE: {
    title: "WeakAuras", hint: "Hol deine WeakAuras aus WoW: die Datei des Addons oder den Text eines Exports (aus dem Spiel oder von wago.io).", file: "WeakAuras-Datei importieren …",
    where: "Die Datei heißt WeakAuras.lua und liegt in WTF\\Account\\<dein Account>\\SavedVariables.", paste: "Export hier einfügen: !WA:2!…", take: "Importieren", taken: "%n Auren importiert. %m davon funktionieren hier.", none: "Das ist keine WeakAuras-Datei und kein Export (!WA:2!…).",
    full: "Im Browser ist kein Platz für so viele Auren. Entferne erst welche.", show: "WeakAuras anzeigen", scale: "Größe", scaleHint: "100 % ist WoW ohne eigene UI-Skalierung. Stell die Skalierung ein, mit der du dort spielst, dann liegt alles wie gewohnt.",
    moveHint: "Solange diese Seite offen ist, siehst du alle eingeschalteten Auren mit Beispielwerten. Zieh sie dorthin, wo du sie haben willst.", back: "Zurück an ihren Platz", remove: "Entfernen", sure: "Wirklich?", works: "%n von %m funktionieren hier",
    off: "Auren, die in WoW auf „Nie laden“ stehen, sind auch hier aus. Setz einen Haken, um sie zu benutzen.",
    problems: { custom: "braucht eigenen Lua-Code, der hier nicht läuft", region: "eine Anzeigeart, die es im Training nicht gibt", trigger: "ein Auslöser, den es im Training nicht gibt", load: "lädt nur unter einer Bedingung, die das Training nicht kennt" },
    lacks: { text: "ohne den Text aus eigenem Lua-Code", condition: "ohne eine Bedingung aus eigenem Lua-Code", picture: "mit dem Zaubersymbol statt des Bildes aus dem Addon" },
  },
};

/** Commands whose name here is ours: the client has none, or does something else on that key. */
export const BINDING_LABELS: Record<ClientLocale, Readonly<Record<string, string>>> = {
  enGB: { TRAININGUSE: "Use the portal or the thing at hand", TOGGLEGAMEMENU: "Cancel: cast, target", STOPCASTING: "Stop casting" },
  deDE: { TRAININGUSE: "Portal oder Gegenstand vor dir benutzen", TOGGLEGAMEMENU: "Abbrechen: Zauber, Ziel", STOPCASTING: "Zauber abbrechen" },
};
