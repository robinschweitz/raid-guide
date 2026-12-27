// What an order can be made of for the boss and the raid shown: the boss module's spells, adds, timers and counters by their game names,
// the groups' spells, and each one's icon. Read by the order dialogue (NewOrder.ts), the order panel (OrderPanel.ts) and the board (Lists.ts).

import { bossOf } from "../engine/bosses/index.ts";
import { assignedSlots } from "../engine/director.ts";
import { KITS, specKey } from "../engine/character/specs.ts";
import { recordOf } from "../engine/spells/data.ts";
import { fillNames } from "../engine/names.ts";
import type { RuleAction, RuleCondition, Slot } from "../engine/playbook.ts";
import type { Editor } from "./Editor.ts";
import type { Sprite } from "./Icons.ts";
import { momentOf, type OrderNames } from "./orders.ts";
import { spellIconKey } from "./pageSpells.ts";

export function namesOf(e: Editor): OrderNames {
  const module = bossOf(e.book.boss);
  const word = (what: "timers" | "counters", key: string): string => {
    const words = module.conditionLabels[what][key];
    if (words === undefined) throw new Error(`boss module "${module.id}": no ${what} label for "${key}" (its conditionLabels)`);
    return fillNames(words[e.locale], e.names);
  };
  return {
    l: e.l,
    bossSpell: (name) => e.names.spells.get(module.spells[name]!) ?? name,
    spell: (id) => e.names.spells.get(id) ?? String(id),
    unit: (kind) => { const def = module.units[kind]; return def ? e.names.creature(def.entry) : kind === "player" ? e.l.board.player : kind; },
    timer: (key) => word("timers", key),
    counter: (key) => word("counters", key),
    stage: (id) => e.stageLabel(id),
    slot: (id) => e.slotLabel(id),
    num: (value) => e.num(value),
  };
}

/** The boss's spells by module name, one for each game name (the one he casts or that shows as a debuff first), by name. */
export function bossSpells(e: Editor): [string, string][] {
  const module = bossOf(e.book.boss), byName = new Map<string, string>();
  const weight = (name: string) => (module.show.casts.includes(module.spells[name]!) ? 0 : module.show.hud.includes(module.spells[name]!) ? 1 : 2);
  for (const name of Object.keys(module.spells).sort((a, b) => weight(a) - weight(b))) {
    const text = e.names.spells.get(module.spells[name]!);
    if (text !== undefined && !byName.has(text)) byName.set(text, name);
  }
  return [...byName].map(([text, name]): [string, string] => [name, text]).sort((a, b) => a[1].localeCompare(b[1]));
}

/** The groups of an order in words: "Everyone" for all of them. */
export function whoText(e: Editor, slots: readonly string[]): string {
  if (!slots.length) return e.l.own.noSlots;
  return e.book.slots.every((s) => slots.includes(s.id)) ? e.l.board.everyone : slots.map((s) => e.slotLabel(s)).join(", ");
}

/** Whether he casts it or it shows as a debuff (the module's timeline and HUD): the likely signs, before his fight's other effects. */
export function isSign(e: Editor, name: string): boolean {
  const { show, spells } = bossOf(e.book.boss);
  return show.casts.includes(spells[name]!) || show.hud.includes(spells[name]!);
}

/** The adds an order can name: those that can be attacked or helped, not the boss. */
export function adds(e: Editor): [string, string][] {
  return Object.entries(bossOf(e.book.boss).units).filter(([k, def]) => k !== "boss" && (def.attackable || def.helped)).map(([k, def]) => [k, e.names.creature(def.entry)]);
}

/** The spells the raid members of these groups have in their kits (character/specs.ts KITS), by name. */
export function castable(e: Editor, slots: readonly string[]): [number, string][] {
  const ids = new Set<number>();
  for (const [member, slot] of assignedSlots(e.raid(), e.book)) if (slots.includes(slot)) for (const id of KITS[specKey(member.cls, member.role, member.spec)] ?? []) ids.add(id);
  return [...ids].filter((id) => e.names.spells.has(id)).map((id): [number, string] => [id, e.names.spells.get(id)!]).sort((a, b) => a[1].localeCompare(b[1]) || a[0] - b[0]);
}

/** SharedDefines.h Targets: TARGET_UNIT_TARGET_ENEMY 6, _ALLY 21, _PARTY 35, _RAID 57. */
const ENEMY = 6, FRIEND = [21, 35, 57];
/** Whom a new cast order aims at until it is changed: the boss for a spell at an enemy, the main tank for one at a friend, else oneself. */
export function firstTarget(spell: number): "boss" | "mainTank" | "self" {
  const targets = (recordOf(spell)?.effects ?? []).map((effect) => effect.target ?? 0);
  return targets.includes(ENEMY) ? "boss" : targets.some((t) => FRIEND.includes(t)) ? "mainTank" : "self";
}

export function bossSpellIcon(e: Editor, name: string): Sprite | undefined { return e.icons?.spell(spellIconKey(bossOf(e.book.boss).spells[name]!)); }

export function slotIcon(e: Editor, who: Slot["who"]): Sprite | undefined {
  if (who.class) return e.icons?.classIcon(who.class);
  if (who.role === "hunter") return e.icons?.classIcon("hunter");
  return e.icons?.role(who.role === "tank" ? "TANK" : who.role === "healer" ? "HEALER" : "DAMAGER");
}

export function conditionIcon(e: Editor, c: RuleCondition): Sprite | undefined {
  const m = momentOf({ when: [c] });
  return m.spell !== undefined ? bossSpellIcon(e, m.spell) : m.unit !== undefined ? e.icons?.spell(m.unit) : undefined;
}

export function actionIcon(e: Editor, act: RuleAction): Sprite | undefined {
  if ("cast" in act) return e.icons?.spell(spellIconKey(act.cast));
  if ("hold" in act) return e.icons?.spell(spellIconKey(act.hold));
  return "target" in act ? e.icons?.spell(act.target[0] ?? "") ?? e.icons?.raidTarget(8) : undefined;
}
