// Macros: a body's lines run at its button's press, against the engine (28 Dec 2026). The rules are the 3.3.5a client's: which lines run
// (src/world/Macros.ts: 0x564db0), the conditions in [] (SecureCmdOptionParse; src/world/MacroConditions.ts holds the same in Lua for the saved
// client), the spell a button shows (0x565c40, 0x5650c0) and the slash commands by their names in the player's language, which GlobalStrings.lua
// has (SLASH_CAST1 …) with the English ones beside them. A command the training has nothing for (chat, emotes, /script, items) does nothing and
// is named in the editor (macroProblems). No Lua runs. Pure, without the page.

import type { Unit, World } from "../engine/types.ts";
import { inWorld } from "../engine/world.ts";
import { isAttackable } from "../engine/units.ts";
import { casterState } from "../engine/spells/state.ts";
import { petOf } from "../engine/pet.ts";
import { macroLines } from "../world/Macros.ts";

export interface MacroMods { shift: boolean; ctrl: boolean; alt: boolean }

/** What the client remembers for the player beside his selection. The mouse's unit comes with each input that needs it. */
export interface MacroSide {
  focus: number | null;
  /** The target before this one (TargetLastTarget). */
  last: number | null;
  /** Where each /castsequence stands, by its text. */
  sequences: Map<string, { step: number; at: number; target: number | null }>;
}

export type MacroCommand = "cast" | "castrandom" | "castsequence" | "stopcasting" | "startattack" | "stopattack" | "cancelaura" | "cancelform" | "target" | "targetexact" | "cleartarget"
  | "targetlasttarget" | "targetenemy" | "assist" | "focus" | "clearfocus" | "petattack" | "petfollow" | "petstay" | "petpassive" | "petdefensive" | "petaggressive" | "stopmacro";

/** The commands by the name of their SLASH_ strings. /use is /cast here: what it names is a spell of the player's or one of his items'. */
const SLASHES: readonly [string, MacroCommand][] = [
  ["CAST", "cast"], ["USE", "cast"], ["CASTRANDOM", "castrandom"], ["USERANDOM", "castrandom"], ["CASTSEQUENCE", "castsequence"], ["STOPCASTING", "stopcasting"],
  ["STARTATTACK", "startattack"], ["STOPATTACK", "stopattack"], ["CANCELAURA", "cancelaura"], ["CANCELFORM", "cancelform"], ["TARGET", "target"], ["TARGET_EXACT", "targetexact"],
  ["CLEARTARGET", "cleartarget"], ["TARGET_LAST_TARGET", "targetlasttarget"], ["TARGET_NEAREST_ENEMY", "targetenemy"], ["ASSIST", "assist"], ["FOCUS", "focus"], ["CLEARFOCUS", "clearfocus"],
  ["PET_ATTACK", "petattack"], ["PET_FOLLOW", "petfollow"], ["PET_STAY", "petstay"], ["PET_PASSIVE", "petpassive"], ["PET_DEFENSIVE", "petdefensive"], ["PET_AGGRESSIVE", "petaggressive"],
  ["STOPMACRO", "stopmacro"],
];
/** The English commands, which every client takes: a macro written in English runs with the German one's texts too. */
const ENGLISH: readonly [string, MacroCommand][] = [
  ["/cast", "cast"], ["/spell", "cast"], ["/use", "cast"], ["/castrandom", "castrandom"], ["/userandom", "castrandom"], ["/castsequence", "castsequence"], ["/stopcasting", "stopcasting"],
  ["/startattack", "startattack"], ["/stopattack", "stopattack"], ["/cancelaura", "cancelaura"], ["/cancelform", "cancelform"], ["/target", "target"], ["/tar", "target"], ["/targetexact", "targetexact"],
  ["/cleartarget", "cleartarget"], ["/targetlasttarget", "targetlasttarget"], ["/targetenemy", "targetenemy"], ["/assist", "assist"], ["/focus", "focus"], ["/clearfocus", "clearfocus"],
  ["/petattack", "petattack"], ["/petfollow", "petfollow"], ["/petstay", "petstay"], ["/petpassive", "petpassive"], ["/petdefensive", "petdefensive"], ["/petaggressive", "petaggressive"], ["/stopmacro", "stopmacro"],
];

/** The slash commands of both languages' GlobalStrings (`strings`), lower case. */
export function slashCommands(strings: ReadonlyMap<string, string>): Map<string, MacroCommand> {
  const commands = new Map(ENGLISH);
  for (const [name, command] of SLASHES) for (let i = 1; i < 10; i++) {
    const text = strings.get(`SLASH_${name}${i}`);
    if (text) commands.set(text.toLowerCase(), command);
  }
  return commands;
}

/** The words a macro is read with: the slash commands, and the names of the player's spells (every language he may have written them in). */
export interface MacroBook {
  commands: ReadonlyMap<string, MacroCommand>;
  /** Lower case name → the spell on his bars or in his kit. */
  spells: ReadonlyMap<string, number>;
  /** Every name of a spell, lower case (an aura's, for /cancelaura and [channeling:…]). */
  names(spell: number): readonly string[];
}

/** The moment a macro runs in. */
export interface MacroMoment {
  world: World;
  me: Unit;
  side: MacroSide;
  mods: MacroMods;
  /** The mouse button that clicked it, 1 for a key. */
  button: number;
  /** The unit under the mouse. */
  mouseover: number | null;
}

/** [stance:n] by the held form or presence: its place on the class's stance bar. */
const STANCES: Readonly<Record<number, number>> = {
  2457: 1, 71: 2, 2458: 3, 48266: 1, 48263: 2, 48265: 3, 9634: 1, 768: 3, 24858: 5, 33891: 5, 15473: 1, 1784: 1, 1787: 1, 2645: 1,
};
const stanceOf = (me: Unit): number => {
  for (const spell of [...me.auras.map((a) => a.spell), ...(me.sheet?.auras ?? [])]) if (STANCES[spell]) return STANCES[spell]!;
  return 0;
};
const STEALTH = new Set([1784, 1787, 5215]);

/** The unit a token or a name stands for, "target" at the end once for each step: `focustarget`, `mouseovertarget`. */
export function unitOfToken(token: string, moment: MacroMoment): Unit | undefined {
  const { world, me, side } = moment, name = token.trim().toLowerCase();
  const by = (id: number | null | undefined): Unit | undefined => (id === null || id === undefined ? undefined : world.units[id]);
  const direct: Record<string, () => Unit | undefined> = {
    player: () => me, target: () => by(me.target), focus: () => by(side.focus), mouseover: () => by(moment.mouseover), pet: () => petOf(world, me) ?? undefined, none: () => undefined,
  };
  if (direct[name]) return direct[name]!();
  const raid = inWorld(world).filter((u) => u.kind === "player");
  const numbered = /^(raid|party)(\d+)$/.exec(name);
  if (numbered) return (numbered[1] === "raid" ? raid : raid.filter((u) => u.id !== me.id).slice(0, 4))[Number(numbered[2]) - 1];
  if (name.endsWith("target")) { const of = unitOfToken(name.slice(0, -6), moment); return of && by(of.target); }
  return raid.find((u) => u.name.toLowerCase() === name);
}

type Test = (args: string[] | null, unit: Unit | undefined, moment: MacroMoment, book: MacroBook) => boolean;
const TESTS: Readonly<Record<string, Test>> = {
  combat: (_a, _u, { world }) => world.run !== undefined && !world.run.counting,
  exists: (_a, unit) => unit !== undefined,
  dead: (_a, unit) => unit !== undefined && !unit.alive,
  harm: (_a, unit, { world }) => unit !== undefined && isAttackable(world, unit),
  help: (_a, unit, { world }) => unit !== undefined && !isAttackable(world, unit),
  mod: (args, _u, { mods }) => {
    const down: Record<string, boolean> = { shift: mods.shift, lshift: mods.shift, ctrl: mods.ctrl, lctrl: mods.ctrl, alt: mods.alt, lalt: mods.alt };
    return args ? args.some((a) => down[a.toLowerCase()] === true) : mods.shift || mods.ctrl || mods.alt;
  },
  stance: (args, _u, { me }) => { const form = stanceOf(me); return args ? args.some((a) => Number(a) === form) : form > 0; },
  channeling: (args, _u, { me }, book) => {
    const casting = casterState(me)?.casting;
    if (!casting?.channel) return false;
    return args ? args.some((a) => book.names(casting.spell).includes(a.toLowerCase())) : true;
  },
  stealth: (_a, _u, { me }) => me.auras.some((a) => STEALTH.has(a.spell)),
  group: (args) => !args || args.some((a) => ["raid", "party"].includes(a.toLowerCase())),
  pet: (_a, _u, { world, me }) => petOf(world, me)?.alive === true,
  button: (args, _u, { button }) => (args ? args.some((a) => Number(a) === button) : button === 1),
  actionbar: (args) => !args || args.includes("1"),
};
const ALIAS: Readonly<Record<string, string>> = { modifier: "mod", form: "stance", btn: "button", bar: "actionbar", party: "group", raid: "group" };
/** Conditions the client has whose state the training does not know: they never hold. */
const NEVER = new Set(["mounted", "indoors", "outdoors", "flying", "flyable", "swimming", "vehicleui", "unithasvehicleui", "equipped", "worn", "bonusbar", "spec"]);

interface Condition { name: string; args: string[] | null; negate: boolean }
interface Group { unit: string | null; conditions: Condition[] }
export interface Clause { groups: Group[]; value: string }

function conditionOf(text: string): Condition {
  const cut = text.indexOf(":");
  let name = (cut < 0 ? text : text.slice(0, cut)).trim().toLowerCase(), negate = false;
  const known = (n: string) => TESTS[ALIAS[n] ?? n] !== undefined || NEVER.has(n);
  if (!known(name) && name.startsWith("no")) { name = name.slice(2); negate = true; }
  const rest = cut < 0 ? "" : text.slice(cut + 1).trim();
  return { name: ALIAS[name] ?? name, args: rest ? rest.split("/").map((a) => a.trim()).filter(Boolean) : null, negate };
}

/** An argument's clauses: "[…][…] value; […] value". */
export function clausesOf(text: string): Clause[] {
  return text.split(";").map((part) => {
    let rest = part.trim();
    const groups: Group[] = [];
    for (let m = /^\[([^\]]*)\]\s*/.exec(rest); m; m = /^\[([^\]]*)\]\s*/.exec(rest)) {
      const group: Group = { unit: null, conditions: [] };
      for (const word of m[1]!.split(",").map((w) => w.trim()).filter(Boolean)) {
        const named = /^@(.+)$/.exec(word) ?? /^target\s*=\s*(.+)$/i.exec(word);
        if (named) group.unit = named[1]!.trim(); else group.conditions.push(conditionOf(word));
      }
      groups.push(group);
      rest = rest.slice(m[0].length);
    }
    return { groups, value: rest.trim() };
  });
}

/** SecureCmdOptionParse: the first clause that holds, with the unit it names; null for none. */
export function chosen(text: string, moment: MacroMoment, book: MacroBook): { value: string; unit: string | null } | null {
  for (const { groups, value } of clausesOf(text)) {
    if (!groups.length) return { value, unit: null };
    for (const group of groups) {
      const unit = unitOfToken(group.unit ?? "target", moment);
      if (group.conditions.every((c) => (TESTS[c.name]?.(c.args, unit, moment, book) ?? false) !== c.negate)) return { value, unit: group.unit };
    }
  }
  return null;
}

/** A spell by the name a macro gives it: "!Name" only switches it on, "Name(Rank 4)" is the player's own rank [I]. */
export function spellNamed(value: string, book: MacroBook): { spell: number; onlyOn: boolean } | undefined {
  const name = value.replace(/^!/, "").trim().toLowerCase();
  const spell = book.spells.get(name) ?? book.spells.get(name.replace(/\s*\([^)]*\)$/, ""));
  return spell === undefined ? undefined : { spell, onlyOn: value.startsWith("!") };
}

/** What a line of a macro asks for. `unit`: null is no unit named (the client's own choice), undefined one that is not there. */
export type MacroStep =
  | { do: "cast"; spell: number; onlyOn: boolean; unit: Unit | null; sequence?: { key: string; length: number } }
  | { do: "target" | "assist" | "focus" | "startattack" | "petattack"; unit: Unit }
  | { do: "cancelaura"; name: string }
  | { do: "targetenemy"; reverse: boolean }
  | { do: "stopcasting" | "stopattack" | "cancelform" | "cleartarget" | "targetlasttarget" | "clearfocus" | "petfollow" | "petstay" | "petpassive" | "petdefensive" | "petaggressive" };

const splitLine = (line: string): { head: string; rest: string } => { const cut = line.search(/\s/); return cut < 0 ? { head: line, rest: "" } : { head: line.slice(0, cut), rest: line.slice(cut).trim() }; };

/** /castsequence's list: "reset=target/combat/10 A, B, C". */
function sequenceOf(value: string): { reset: string[]; names: string[] } {
  const m = /^reset\s*=\s*(\S+)\s*(.*)$/i.exec(value);
  return { reset: m ? m[1]!.toLowerCase().split("/") : [], names: (m ? m[2]! : value).split(",").map((n) => n.trim()).filter(Boolean) };
}
/** The step a sequence stands at, begun anew by its reset (its seconds count from its last press [I]). */
function sequenceStep(value: string, moment: MacroMoment): { key: string; names: string[]; step: number } {
  const { reset, names } = sequenceOf(value), key = value.toLowerCase(), at = moment.side.sequences.get(key);
  const seconds = reset.map(Number).find((n) => n > 0);
  const over = !at || (seconds !== undefined && moment.world.time - at.at >= seconds * 1000) || (reset.includes("target") && at.target !== moment.me.target)
    || (["shift", "ctrl", "alt"] as const).some((m) => reset.includes(m) && moment.mods[m]);
  return { key, names, step: over ? 0 : at.step % Math.max(1, names.length) };
}

/**
 * A line's step at this moment, null when it asks for nothing: no clause holds, its unit is not there, its spell is not the player's, or the
 * training has no such command. "stop" ends the macro (/stopmacro).
 */
export function macroStep(line: string, moment: MacroMoment, book: MacroBook): MacroStep | "stop" | null {
  const { head, rest } = splitLine(line);
  const command = book.commands.get(head.toLowerCase());
  if (!command) return null;
  const choice = chosen(rest, moment, book);
  if (!choice) return null;
  const { value } = choice;
  const named = choice.unit === null ? null : unitOfToken(choice.unit, moment);
  switch (command) {
    case "stopmacro": return "stop";
    case "cast": case "castrandom": case "castsequence": {
      if (named === undefined) return null;
      let name = value, sequence: { key: string; length: number } | undefined;
      if (command === "castsequence") {
        const { key, names, step } = sequenceStep(value, moment);
        name = names[step] ?? "";
        sequence = { key, length: names.length };
      } else if (command === "castrandom") {
        const names = value.split(",").map((n) => n.trim()).filter(Boolean);
        // [I] By the clock, not by the run's random numbers: a macro must not change what the seed gives the fight.
        name = names[Math.floor(moment.world.time / 7) % Math.max(1, names.length)] ?? "";
      }
      const spell = name ? spellNamed(name, book) : undefined;
      return spell ? { do: "cast", ...spell, unit: named, ...(sequence ? { sequence } : {}) } : null;
    }
    case "target": case "targetexact": case "assist": case "focus": case "startattack": case "petattack": {
      const unit = value ? unitOfToken(value, moment) : named ?? (choice.unit === null ? unitOfToken("target", moment) : undefined);
      return unit ? { do: command === "targetexact" ? "target" : command, unit } : null;
    }
    case "cancelaura": return value ? { do: "cancelaura", name: value.toLowerCase() } : null;
    case "targetenemy": return { do: "targetenemy", reverse: value === "1" };
    default: return { do: command };
  }
}

/** A sequence's press went out: it stands at its next step. */
export function sequenceDone(moment: MacroMoment, sequence: { key: string; length: number }, value: MacroStep & { do: "cast" }): void {
  const { step } = sequenceStep(sequence.key, moment);
  moment.side.sequences.set(sequence.key, { step: (step + 1) % sequence.length, at: moment.world.time, target: value.unit?.id ?? moment.me.target });
}

/**
 * The spell a macro's button shows and casts, by 0x565c40's order (src/world/Macros.ts resolveMacro): its #show or #showtooltip line's name, else
 * the first /cast, /use, /castrandom or /castsequence line that holds now; with the unit it goes to (null: none named).
 */
export function macroFace(body: string, moment: MacroMoment, book: MacroBook): { spell: number; unit: Unit | null } | null {
  for (const line of body.split(/\r?\n/)) {
    const { head, rest } = splitLine(line.trim());
    if (/^#show/i.test(head) && rest) {
      const choice = chosen(rest, moment, book), spell = choice && spellNamed(choice.value, book);
      if (spell) return { spell: spell.spell, unit: (choice.unit && unitOfToken(choice.unit, moment)) || null };
      if (!rest.startsWith("[")) return null;
      continue;
    }
    if (!head.startsWith("/")) continue;
    const step = macroStep(line.trim(), moment, book);
    if (step && step !== "stop" && step.do === "cast") return { spell: step.spell, unit: step.unit };
  }
  return null;
}

/** What of a macro does nothing here: a command the training lacks, a spell the player has not, a condition it cannot read. */
export interface MacroProblem { line: number; kind: "command" | "spell" | "condition"; what: string }
export function macroProblems(body: string, book: MacroBook): MacroProblem[] {
  const problems: MacroProblem[] = [];
  body.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line.startsWith("/") && !/^#show/i.test(line)) return;
    const { head, rest } = splitLine(line);
    const command = line.startsWith("/") ? book.commands.get(head.toLowerCase()) : "cast";
    if (!command) { problems.push({ line: i + 1, kind: "command", what: head }); return; }
    for (const clause of clausesOf(rest)) {
      for (const c of clause.groups.flatMap((g) => g.conditions)) if (!TESTS[c.name]) problems.push({ line: i + 1, kind: "condition", what: c.name });
      const names = command === "castsequence" ? sequenceOf(clause.value).names : command === "castrandom" ? clause.value.split(",").map((n) => n.trim()) : command === "cast" ? [clause.value] : [];
      for (const name of names) if (name && !spellNamed(name, book)) problems.push({ line: i + 1, kind: "spell", what: name });
    }
  });
  return problems;
}

export { macroLines };
