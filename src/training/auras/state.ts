// What a WeakAura shows at a moment of the fight: its triggers against the world, their combination, its conditions and its texts, by the rules of
// the addon (WeakAuras 5.20.2, BuffTrigger2.lua, Prototypes.lua, Conditions.lua, Types.lua). Nothing of the aura's own Lua runs: an aura that needs
// it is marked when it is read (model.ts). Pure but for `Fired`, which remembers what the combat log set off.

import type { StreamEvent } from "../../engine/stream.ts";
import type { Unit } from "../../engine/types.ts";
import { casterState } from "../../engine/spells/state.ts";
import { itemCount } from "../../engine/spells/items.ts";
import { isMoving } from "../../engine/spells/reach.ts";
import { petOf } from "../../engine/pet.ts";
import { isAttackable } from "../../engine/units.ts";
import { inWorld } from "../../engine/world.ts";
import type { ButtonState } from "../actionBar.ts";
import type { ShownAura } from "../auraFrames.ts";
import { spellNamed, unitOfToken, type MacroBook, type MacroMoment } from "../macros.ts";
import { list, num, str, table, triggersOf, type Aura, type Data } from "./model.ts";

/** A trigger's state: what the texts and conditions of the addon read of it. */
export interface State {
  spell?: number | undefined; name: string;
  /** World ms it ends, and its whole length in ms; absent: no time. */
  expires?: number | undefined; duration?: number | undefined;
  value?: number | undefined; total?: number | undefined; stacks?: number | undefined;
  unit?: Unit | undefined; caster?: Unit | undefined;
  onCooldown?: boolean | undefined; inRange?: boolean | undefined; buffed?: boolean | undefined;
  /** The clone it is (a unit, an aura). */
  key?: string | undefined;
}

export interface AuraMoment {
  moment: MacroMoment;
  book: MacroBook;
  /** A unit's auras as the client shows them. */
  auras(unit: Unit): readonly ShownAura[];
  /** A spell's names, lower case, in both languages; empty while they load. */
  names(spell: number): readonly string[];
  /** A spell of the player's as its button shows it; null for one he does not have. */
  button(spell: number): ButtonState | null;
  /** His spell that uses an item; undefined for none. */
  itemSpell(item: number): number | undefined;
  fired: Fired;
}

const compare = (a: number, op: string, b: number): boolean => (op === "<" ? a < b : op === "<=" ? a <= b : op === ">" ? a > b : op === "~=" || op === "!=" ? a !== b : op === "==" || op === "=" ? a === b : a >= b);
/** A number the addon keeps either plain or as the first of a list. */
const first = (value: Data[string] | undefined): string => str(typeof value === "object" ? list(value)[0] : value);
const holds = (value: number, t: Data, key: string): boolean => t[`use_${key}`] !== true || compare(value, first(t[`${key}_operator`]), num(first(t[key])));

/** The spell a trigger names: his own by name or id, one of any rank. */
export function spellOf(value: Data[string] | undefined, at: Pick<AuraMoment, "book" | "names">): number | undefined {
  const one = typeof value === "object" ? list(value)[0] : value, id = num(one as number);
  if (id > 0) { for (const name of at.names(id)) { const hit = spellNamed(name, at.book); if (hit) return hit.spell; } return undefined; }
  return typeof one === "string" && one ? spellNamed(one, at.book)?.spell : undefined;
}

const DISPEL: Readonly<Record<number, string>> = { 0: "none", 1: "magic", 2: "curse", 3: "disease", 4: "poison", 9: "enrage" };
const GROUPS = new Set(["group", "raid", "party", "boss", "nameplate", "multi", "arena"]);

function unitsOf(t: Data, at: AuraMoment): Unit[] {
  const { world, me } = at.moment, unit = str(t.unit, "player");
  if (!GROUPS.has(unit)) { const one = unitOfToken(unit === "member" ? str(t.specificUnit) : unit, at.moment); return one ? [one] : []; }
  const all = inWorld(world);
  if (unit === "boss") return all.filter((u) => u.kind === "boss" && u.alive);
  if (unit === "nameplate" || unit === "multi") return all.filter((u) => u.alive && (isAttackable(world, u) || (unit === "multi" && u.kind === "player")));
  const wanted = table(t.class), single = str(wanted.single).toLowerCase(), several = Object.keys(table(wanted.multi)).map((c) => c.toLowerCase());
  return all.filter((u) => u.kind === "player" && (t.ignoreSelf !== true || u.id !== me.id) && (t.ignoreDead !== true || u.alive)
    && (t.useClass !== true || (single ? u.cls === single : !several.length || several.includes(u.cls ?? ""))));
}

function auraStates(t: Data, at: AuraMoment): State[] {
  const { world, me } = at.moment, group = GROUPS.has(str(t.unit)), now = world.time, showOn = str(t.matchesShowOn, "showOnActive");
  const names = t.useName === true ? list(t.auranames).map((n) => str(n)).filter(Boolean) : [], ids = t.useExactSpellId === true ? list(t.auraspellids).map((n) => num(n)).filter(Boolean) : [];
  const words = new Set(names.flatMap((n) => (/^\d+$/.test(n) ? at.names(Number(n)) : [n.toLowerCase()]))), byId = new Set(names.filter((n) => /^\d+$/.test(n)).map(Number));
  const pet = petOf(world, me)?.id, kinds = table(t.debuffClass), pattern = t.useNamePattern === true ? str(t.namePattern_name).toLowerCase() : "";
  const fits = (a: ShownAura): boolean => {
    if (t.debuffType !== "BOTH" && a.helpful !== (str(t.debuffType, "HELPFUL") === "HELPFUL")) return false;
    if ((names.length || ids.length) && !ids.includes(a.spell) && !byId.has(a.spell) && !(words.size && at.names(a.spell).some((n) => words.has(n)))) return false;
    if (pattern && !at.names(a.spell).some((n) => (str(t.namePattern_operator) === "==" ? n === pattern : n.includes(pattern)))) return false;
    if (group || showOn !== "showOnMissing") {
      const own = a.source === me.id || (pet !== undefined && a.source === pet);
      if (typeof t.ownOnly === "boolean" && t.ownOnly !== own) return false;
      if (t.useStacks === true && !compare(a.count, str(t.stacksOperator), num(t.stacks))) return false;
      if (t.use_debuffClass === true && kinds[DISPEL[a.dispel] ?? "none"] !== true) return false;
      if (t.useRem === true && !compare(a.until === null ? Infinity : (a.until - now) / 1000, str(t.remOperator), num(t.rem))) return false;
    }
    return true;
  };
  const stateOf = (a: ShownAura, unit: Unit): State => ({
    spell: a.spell, name: at.names(a.spell)[0] ?? "", expires: a.until ?? undefined, duration: a.total ?? undefined, stacks: a.count, unit, caster: a.source === null ? undefined : world.units[a.source], buffed: true,
    key: `${unit.id}:${a.spell}:${a.source}`,
  });
  const units = unitsOf(t, at), found = units.map((unit) => ({ unit, states: at.auras(unit).filter(fits).map((a) => stateOf(a, unit)) }));
  // The default of several matches is the one that ends first (matchCombineFunctions "showLowest").
  const matches = found.flatMap((f) => f.states).sort((a, b) => ((a.expires ?? Infinity) - (b.expires ?? Infinity) || 0) * (/^showHighest/.test(str(t.combineMode)) ? -1 : 1));
  if (!group) {
    if (!units.length) return t.unitExists === true && str(t.unit) !== "player" && showOn !== "showOnActive" ? [{ name: "", buffed: false }] : [];
    if (showOn === "showOnMissing") return matches.length ? [] : [{ name: "", unit: units[0], buffed: false }];
    if (showOn === "showAlways") return matches.length ? (t.showClones === true ? matches : [matches[0]!]) : [{ name: "", unit: units[0], buffed: false }];
    if (showOn === "showOnMatches" ? !compare(matches.length, str(t.match_countOperator), num(t.match_count)) : !matches.length) return [];
    return t.showClones === true ? matches : [matches[0] ?? { name: "", unit: units[0], buffed: false }];
  }
  const affected = found.filter((f) => f.states.length);
  if (t.useMatch_count === true && !compare(matches.length, str(t.match_countOperator), num(t.match_count))) return [];
  if (t.useGroup_count === true) {
    const wanted = str(t.group_count).trim(), part = wanted.endsWith("%") ? num(wanted.slice(0, -1).replace(/%$/, "")) / 100 : null;
    if (part !== null ? !units.length || !compare(affected.length / units.length, str(t.group_countOperator), part) : !compare(affected.length, wanted ? str(t.group_countOperator) : ">", num(wanted))) return [];
  }
  if (t.showClones === true && t.combinePerUnit === true) {
    const mode = str(t.unit) === "multi" ? "affected" : str(t.perUnitMode, "affected");
    return found.filter((f) => mode === "all" || (mode === "unaffected") !== f.states.length > 0).map(({ unit, states }) => ({ ...(states[0] ?? { name: "", unit, buffed: false }), key: String(unit.id) }));
  }
  if (t.showClones === true) return matches;
  if (t.useMatch_count !== true && t.useGroup_count !== true && !matches.length) return [];
  return [matches[0] ? { ...matches[0], key: undefined, stacks: matches[0].stacks } : { name: "", buffed: false }];
}

/** A cooldown's state by its trigger's "show on"; the global cooldown counts only where the trigger asks for it. */
function cooldownState(t: Data, spell: number | undefined, at: AuraMoment, name: string): State[] {
  const button = spell === undefined ? null : at.button(spell), { world, me } = at.moment;
  if (spell === undefined || !button) return [];
  const own = (casterState(me)?.cooldowns[spell] ?? 0) - world.time, gcd = own <= 0 || own < button.left, left = !gcd || t.use_showgcd === true ? button.left : 0, showOn = str(t.genericShowOn, "showOnCooldown");
  const running = left > 0 && !gcd;
  if (showOn === "showOnReady" ? running : showOn === "showOnCooldown" ? !running : false) return [];
  if (showOn !== "showOnReady" && t.use_remaining === true && (!running || !holds(left / 1000, t, "remaining"))) return [];
  return [{ spell, name, onCooldown: running, inRange: !button.far, stacks: button.count, ...(left > 0 ? { expires: world.time + left, duration: button.total } : {}) }];
}

/** A yes, no or either of the addon's: unset and "either" always hold. */
const tri = (t: Data, key: string, value: boolean): boolean => typeof t[`use_${key}`] !== "boolean" || t[`use_${key}`] === value;

/** What a trigger has to show now; several for its clones. */
export function triggerStates(t: Data, at: AuraMoment, key: string): State[] {
  if (t.type === "aura2") return auraStates(t, at);
  const { world, me } = at.moment, event = str(t.event), caster = casterState(me), inverse = t.use_inverse === true;
  const nameOf = (spell: number | undefined): string => (spell === undefined ? "" : at.names(spell)[0] ?? "");
  const unit = unitOfToken(str(t.unit, "player"), at.moment) ?? (GROUPS.has(str(t.unit)) ? unitsOf(t, at)[0] : undefined);
  switch (event) {
    case "Cooldown Progress (Spell)": { const spell = spellOf(t.spellName, at); return cooldownState(t, spell, at, nameOf(spell)); }
    case "Cooldown Progress (Item)": { const spell = at.itemSpell(num(t.itemName)); return cooldownState(t, spell, at, nameOf(spell)); }
    case "Spell Known": { const spell = spellOf(t.spellName, at); return (spell !== undefined) !== inverse ? [{ spell, name: nameOf(spell) }] : []; }
    case "Action Usable": {
      const spell = spellOf(t.spellName, at), button = spell === undefined ? null : at.button(spell);
      if (!button) return [];
      const ready = !button.unusable && (t.use_ignoreSpellCooldown === true || (caster?.cooldowns[spell!] ?? 0) <= world.time) && (t.use_targetRequired !== true || (me.target !== null && !button.far));
      return ready !== inverse ? [{ spell, name: nameOf(spell), inRange: !button.far, stacks: button.count }] : [];
    }
    case "Global Cooldown": {
      const left = Math.max(0, ...Object.values(caster?.gcd ?? {}).map((end) => end - world.time));
      return left > 0 !== inverse ? [{ name: "", ...(left > 0 ? { expires: world.time + left, duration: Math.max(left, 1500) } : {}) }] : [];
    }
    case "Item Count": { const count = itemCount(me, num(t.itemName)), spell = at.itemSpell(num(t.itemName)); return holds(count, t, "count") ? [{ spell, name: nameOf(spell), value: count, total: 0, stacks: count }] : []; }
    case "Conditions": {
      const pet = petOf(world, me)?.alive === true, moving = isMoving(me), fighting = world.run !== undefined && !world.run.counting;
      return tri(t, "incombat", fighting) && tri(t, "alive", me.alive) && tri(t, "HasPet", pet) && tri(t, "ismoving", moving) && ["pvpflagged", "vehicle", "resting", "mounted", "afk"].every((k) => tri(t, k, false)) ? [{ name: "" }] : [];
    }
    case "Unit Characteristics": {
      if (!unit) return [];
      const hostile = isAttackable(world, unit), wanted = str(table(t.class).single).toLowerCase();
      if (!tri(t, "attackable", hostile) || !tri(t, "dead", !unit.alive) || !tri(t, "character", unit.kind === "player") || !tri(t, "inCombat", world.run !== undefined && !world.run.counting)) return [];
      if ((t.use_hostility === true && str(t.hostility) !== (hostile ? "hostile" : "friendly")) || (t.use_class === true && wanted && unit.cls !== wanted) || (t.use_name === true && first(t.name).toLowerCase() !== unit.name.toLowerCase())) return [];
      return [{ name: unit.name, unit }];
    }
    case "Health": case "Power": {
      if (!unit) return [];
      const health = event === "Health", value = health ? unit.hp : unit.power ?? 0, total = health ? unit.maxHp : unit.maxPower ?? 0, percent = total > 0 ? (value / total) * 100 : 0;
      const kept = health ? holds(value, t, "health") && holds(percent, t, "percenthealth") : holds(value, t, "power") && holds(percent, t, "percentpower");
      return kept && (health || total > 0) ? [{ name: unit.name, unit, value, total }] : [];
    }
    case "Cast": {
      const cast = unit && casterState(unit)?.casting;
      if (!cast || cast.ends <= world.time || cast.ends <= cast.started) return inverse && unit ? [{ name: "", unit }] : [];
      const ids = [...(t.use_spellId === true ? list(t.spellId) : []), ...(t.use_spellIds === true ? list(t.spellIds) : []), ...(t.use_spellNames === true ? list(t.spellNames) : [])];
      const hit = !ids.length || ids.some((id) => num(id) === cast.spell || at.names(num(id)).some((n) => at.names(cast.spell).includes(n)) || at.names(cast.spell).includes(str(id).toLowerCase()));
      return hit !== inverse ? [{ spell: cast.spell, name: nameOf(cast.spell), unit, caster: unit, expires: cast.ends, duration: cast.ends - cast.started }] : [];
    }
    case "Combat Log": return at.fired.of(key, world.time);
    default: return [];
  }
}

/** What the combat log set off: a trigger shows for its duration from the event on (its "timed" hide). */
export class Fired {
  readonly #states = new Map<string, State>();
  #seen = 0;
  of(key: string, now: number): State[] { const s = this.#states.get(key); return s && s.expires! > now ? [s] : []; }
  /** Read the events since the last call; a rewound fight starts afresh. */
  read(events: readonly StreamEvent[], auras: readonly Aura[], at: Omit<AuraMoment, "fired">): void {
    if (events.length < this.#seen) { this.#states.clear(); this.#seen = 0; }
    const from = this.#seen;
    this.#seen = events.length;
    if (from === events.length) return;
    const watching = auras.flatMap((aura) => triggersOf(aura.data).flatMap((t, i) => (t.event === "Combat Log" && t.type === "combatlog" ? [{ key: `${aura.id}/${i}`, t }] : [])));
    if (watching.length) for (let i = from; i < events.length; i++) for (const { key, t } of watching) { const s = logged(events[i]!, t, at); if (s) this.#states.set(key, s); }
  }
}

function logged(e: StreamEvent, t: Data, at: Omit<AuraMoment, "fired">): State | null {
  const suffix = str(t.subeventSuffix), { world, me } = at.moment;
  let source: number | null = null, dest: number | null = null, spell = 0, amount: number | undefined;
  if (e.e === "cast" && suffix === "_CAST_START") [source, dest, spell] = [e.unit, e.target, e.spell];
  else if (e.e === "spell" && (suffix === "_CAST_SUCCESS" || suffix === "_SUMMON")) [source, dest, spell] = [e.unit, e.target, e.spell];
  else if (e.e === "aura" && suffix === (e.on ? ((e.stacks ?? 1) > 1 ? "_AURA_APPLIED_DOSE" : "_AURA_APPLIED") : "_AURA_REMOVED")) [source, dest, spell] = [e.source, e.unit, e.spell];
  else if (e.e === "damage" && suffix === "_DAMAGE" && (str(t.subeventPrefix) === "SPELL_PERIODIC") === (e.tick === true)) [source, dest, spell, amount] = [e.source, e.unit, e.spell, e.amount];
  else if (e.e === "heal" && suffix === "_HEAL" && (str(t.subeventPrefix) === "SPELL_PERIODIC") === (e.tick === true)) [source, dest, spell, amount] = [e.source, e.unit, e.spell, e.amount];
  else if (e.e === "miss" && suffix === "_MISSED") [source, dest, spell] = [e.source, e.unit, e.spell];
  else if (e.e === "interrupt" && suffix === "_INTERRUPT") [source, dest, spell] = [e.by, e.unit, e.spell];
  else if (e.e === "dispel" && suffix === "_DISPEL") [source, dest, spell] = [e.source, e.unit, e.spell];
  else return null;
  const party = (id: number | null, flag: string): boolean => { const unit = id === null ? undefined : world.units[id]; return flag === "Mine" ? id === me.id : flag === "NotInGroup" ? unit?.kind !== "player" : unit?.kind === "player"; };
  const is = (id: number | null, use: Data[string] | undefined, token: string): boolean => use !== true || (id !== null && unitOfToken(token, at.moment)?.id === id);
  if (!is(source, t.use_sourceUnit, str(t.sourceUnit)) || !is(dest, t.use_destUnit, str(t.destUnit))) return null;
  if ((t.use_sourceFlags === true && !party(source, str(t.sourceFlags))) || (t.use_destFlags === true && !party(dest, str(t.destFlags)))) return null;
  const wanted = [...(t.use_spellId === true ? list(t.spellId).concat(typeof t.spellId === "object" ? [] : [t.spellId ?? 0]) : []), ...(t.use_spellName === true ? list(t.spellName).concat(typeof t.spellName === "object" ? [] : [t.spellName ?? ""]) : [])]
    .filter((w) => str(w) !== "" && str(w) !== "0");
  const names = at.names(spell);
  if (wanted.length && !wanted.some((w) => num(w) === spell || names.includes(str(w).toLowerCase()) || (num(w) > 0 && at.names(num(w)).some((n) => names.includes(n))))) return null;
  const length = num(t.duration, 1) * 1000;
  return { spell, name: names[0] ?? "", expires: e.t + length, duration: length, value: amount, unit: dest === null ? undefined : world.units[dest], caster: source === null ? undefined : world.units[source] };
}

/** Whether an aura is loaded for this player and moment. */
export function loads(aura: Aura, at: AuraMoment): boolean {
  const load = table(aura.data.load), { world, me } = at.moment, cls = table(load.class), classes = Object.keys(table(cls.multi)).map((c) => c.toLowerCase());
  if (load.use_class === true && str(cls.single).toLowerCase() !== me.cls) return false;
  if (load.use_class === false && classes.length && !classes.includes(me.cls ?? "")) return false;
  if (!tri(load, "alive", me.alive) || !tri(load, "combat", world.run !== undefined && !world.run.counting)) return false;
  if (load.use_spellknown === true && spellOf(load.spellknown, at) === undefined) return false;
  if (load.use_race === true && at.moment.me.sheet && !raceIs(me, str(table(load.race).single))) return false;
  const players = world.units.filter((u) => u.kind === "player").length, size = str(table(load.size).single);
  return load.use_size !== true || !/^(ten|twentyfive)$/.test(size) || (size === "ten") === players <= 10;
}

/** ChrRaces.dbc's numbers by UnitRace's second word. */
const RACES: Readonly<Record<string, number>> = { Human: 1, Orc: 2, Dwarf: 3, NightElf: 4, Scourge: 5, Tauren: 6, Gnome: 7, Troll: 8, BloodElf: 10, Draenei: 11 };
const raceIs = (me: Unit, race: string): boolean => RACES[race] === undefined || me.sheet!.race === RACES[race];

/** One thing to draw: the aura or a clone of it. */
export interface Shown {
  key: string;
  /** By trigger, from 0: its state, or undefined while it does not hold. */
  states: readonly (State | undefined)[];
  /** The state whose time, icon and name it shows. */
  active: State;
  /** Its display with what its conditions change. */
  data: Data;
}

/** An aura now: nothing when its triggers do not hold. */
export function auraNow(aura: Aura, at: AuraMoment): Shown[] {
  const triggers = triggersOf(aura.data), all = triggers.map((t, i) => triggerStates(t, at, `${aura.id}/${i}`)), how = table(aura.data.triggers);
  const held = all.filter((s) => s.length).length;
  if (!held || (str(how.disjunctive, "all") !== "any" && held < triggers.length)) return [];
  const mode = num(how.activeTriggerMode, -10), lead = mode > 0 && all[mode - 1]?.length ? mode - 1 : all.findIndex((s) => s.length > 0);
  const cloned = all.findIndex((s) => s.length > 1), over = cloned >= 0 ? cloned : lead;
  return all[over]!.map((state, i) => {
    const states = all.map((s, n) => (n === over ? state : s[0]));
    return { key: state.key ?? String(i), states, active: states[lead]!, data: changed(aura.data, states, at) };
  });
}

/** Conditions.lua: a check of one trigger's state, or several joined. */
function checked(check: Data, states: readonly (State | undefined)[], now: number): boolean {
  const variable = str(check.variable);
  if (variable === "AND" || variable === "OR") { const parts = list(check.checks).map((c) => checked(table(c), states, now)); return variable === "AND" ? parts.length > 0 && parts.every(Boolean) : parts.some(Boolean); }
  const trigger = num(check.trigger), state = states[trigger - 1], op = str(check.op, "=="), value = num(check.value), yes = check.value === true || value === 1;
  if (trigger === -1) return variable === "alwaystrue";
  if (variable === "show") return (state !== undefined) === yes;
  if (!state) return false;
  const timer = (end: number | undefined): boolean => end !== undefined && (op === "==" ? Math.abs((end - now) / 1000 - value) < 0.05 : compare((end - now) / 1000, op, value));
  const number = (n: number | undefined): boolean => n !== undefined && compare(n, op, value);
  switch (variable) {
    case "expirationTime": return timer(state.expires);
    case "duration": return number(state.duration === undefined ? 0 : state.duration / 1000);
    case "stacks": return number(state.stacks);
    case "spellId": return number(state.spell);
    case "value": case "health": case "power": case "count": return number(state.value);
    case "total": return number(state.total);
    case "percenthealth": case "percentpower": return number(state.total ? ((state.value ?? 0) / state.total) * 100 : 0);
    case "buffed": return (state.buffed === true) === yes;
    case "onCooldown": return (state.onCooldown === true) === yes;
    case "spellInRange": return state.inRange !== undefined && state.inRange === yes;
    case "name": return str(check.value).toLowerCase() === state.name;
    default: return false;
  }
}

function changed(data: Data, states: readonly (State | undefined)[], at: AuraMoment): Data {
  const conditions = list(data.conditions).map(table);
  if (!conditions.length) return data;
  const out: Data = { ...data }, parts: Data = { ...table(data.subRegions) };
  let before = false;
  for (const condition of conditions) {
    // "else if": only when none of the ones it hangs on held.
    const hit: boolean = !(condition.linked === true && before) && checked(table(condition.check), states, at.moment.world.time);
    before = condition.linked === true ? before || hit : hit;
    if (hit) for (const change of list(condition.changes).map(table)) {
      const sub = /^sub\.(\d+)\.(.+)$/.exec(str(change.property)), value = change.value;
      if (value === undefined) continue;
      if (sub) parts[sub[1]!] = { ...table(parts[sub[1]!]), [sub[2]!]: value }; else if (typeof change.property === "string") out[change.property] = value;
    }
  }
  out.subRegions = parts;
  return out;
}

/** Types.lua's time formats: seconds, and minutes with them over 60; `legacy` rounds down. */
export function timeText(seconds: number, format = 0, threshold = 60, precision = 1, legacy = false): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  if (threshold > 0 && seconds < threshold) return seconds.toFixed(precision);
  if (format === 1 || format === 2) return seconds >= 3600 ? `${Math.ceil(seconds / 3600)}h` : seconds >= 60 ? `${Math.ceil(seconds / 60)}m` : `${Math.ceil(seconds)}${format === 1 ? "s" : ""}`;
  const whole = legacy ? Math.floor(seconds) : Math.ceil(seconds);
  return whole > 60 ? `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}` : String(whole);
}

/** A text with its %p, %t, %s, %n, %1.p and %name filled; `prefix`: where its formats are kept ("text_text_format_" or "displayText_format_"). */
export function filled(text: string, from: Data, prefix: string, shown: Pick<Shown, "states" | "active">, now: number, title: (spell: number) => string | undefined): string {
  const one = (symbol: string): string => {
    const dot = /^(\d+)\.(.+)$/.exec(symbol), state = dot ? shown.states[Number(dot[1]) - 1] : shown.active, name = dot ? dot[2]! : symbol;
    if (!state) return "";
    const get = (key: string): Data[string] | undefined => from[`${prefix}${symbol}_${key}`];
    const time = (ms: number): string => timeText(ms / 1000, num(get("time_format")), num(get("time_dynamic_threshold"), 60), num(get("time_precision"), 1), get("time_legacy_floor") === true);
    const spellTitle = state.spell !== undefined ? title(state.spell) ?? state.name : state.name;
    switch (name) {
      case "p": case "expirationTime": return state.expires !== undefined ? time(state.expires - now) : state.value !== undefined ? String(Math.round(state.value)) : "";
      case "t": case "duration": return state.duration !== undefined ? time(state.duration) : state.total ? String(Math.round(state.total)) : "";
      case "s": case "stacks": return state.stacks ? String(state.stacks) : "";
      case "n": case "name": case "spellName": case "spell": return spellTitle;
      case "unitName": case "destName": return state.unit?.name ?? "";
      case "casterName": case "unitCaster": case "sourceName": return state.caster?.name ?? "";
      case "spellId": return state.spell === undefined ? "" : String(state.spell);
      case "health": case "power": case "value": case "amount": case "count": return state.value === undefined ? "" : String(Math.round(state.value));
      case "percenthealth": case "percentpower": return state.total ? String(Math.round(((state.value ?? 0) / state.total) * 100)) : "";
      default: return "";
    }
  };
  return text.replace(/%%|%\{([\w.]+)\}|%((?:\d+\.)?[A-Za-z]\w*)/g, (all, braced: string | undefined, bare: string | undefined) => {
    if (all === "%%") return "%";
    if (braced !== undefined) return one(braced);
    // "%ps": a letter's symbol with text behind it.
    const letter = /^((?:\d+\.)?[ptsnic])(?=[A-Z0-9_]|$)/.exec(bare!);
    return letter ? one(letter[1]!) + bare!.slice(letter[1]!.length) : one(bare!);
  }).replace(/\|c[0-9a-fA-F]{8}|\|r/g, "").replace(/\\n|\|n/g, "\n");
}
