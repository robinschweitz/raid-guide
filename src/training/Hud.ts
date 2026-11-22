// Our own HUD (decision 7), drawn in the DOM over the 3D view: the player's frame with runes and
// runic power, the target, the boss with his cast bar, the raid, the action bar with the spells' own
// icons and cooldowns, the countdown, the boss's warnings, and the player's order from the plan.
// Game text (spell and unit names) comes from the game data; our own labels are in both locales.

import { inWorld } from "../engine/world.ts";
import type { World, Unit } from "../engine/types.ts";
import type { ClientLocale } from "../locale/ClientLocale.ts";
import { DK } from "../engine/abilities.ts";
import { eventsOf } from "../engine/stream.ts";
import { dist } from "../engine/geometry.ts";
import { CLASS_COLOR } from "./Looks.ts";
import type { BossText } from "../engine/boss.ts";
import { unitDef } from "../engine/units.ts";

/** Our own labels (decision 9: enGB and deDE, listed in docs/BROWSER-TEXT.md). */
const LABELS: Record<ClientLocale, Record<string, string>> = {
  enGB: { yourSpot: "Your place", onSpot: "on your place", away: "yd off" },
  deDE: { yourSpot: "Dein Platz", onSpot: "auf deinem Platz", away: "m daneben" },
};

export interface SpellInfo { name: string; icon: string | undefined }


export interface HudOptions {
  locale: ClientLocale;
  spells: Map<number, SpellInfo>;
  iconUrl(icon: string): Promise<string | undefined>;
  /** A unit's name in this locale (the boss and spikes from AzerothCore's creature_template_locale). */
  nameOf(unit: Unit): string;
  /** GlobalStrings (CHAT_MONSTER_YELL_GET, ...). */
  strings: ReadonlyMap<string, string>;
  /** The boss's yells and emotes (his module's texts). */
  texts: readonly BossText[];
  /** A unit's creature entry (its boss module's definition), for its yells; undefined for a player. */
  entryOf(unit: Unit): number | undefined;
  /** A yell's voice (SoundEntries id), when sound is on. */
  voice?(sound: number): void;
  /** The sound switch (labelled ENABLE_SOUND, GlobalStrings): its state and a change. */
  sound?: { on: boolean; set(on: boolean): void };
}

/** The action bar: key 1–9 → ability id in the Death Knight kit. */
export const BAR = ["plagueStrike", "icyTouch", "heartStrike", "deathStrike", "runeStrike", "deathAndDecay", "darkCommand", "iceboundFortitude", "vampiricBlood"];

const CSS = `
#hud .frame { position: absolute; background: rgba(10,12,16,.78); border: 1px solid #3a3f4a; border-radius: 6px; padding: 6px 8px; box-shadow: 0 2px 8px rgba(0,0,0,.5); }
#hud .name { font-weight: 600; font-size: 13px; margin-bottom: 4px; text-shadow: 0 1px 2px #000; display: flex; justify-content: space-between; gap: 8px; }
#hud .bar { position: relative; height: 18px; background: #1b1e24; border-radius: 3px; overflow: hidden; margin-top: 3px; }
#hud .bar > i { position: absolute; inset: 0 auto 0 0; display: block; transition: width .15s linear; }
#hud .bar > span { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 11px; text-shadow: 0 1px 2px #000; }
#hud .hp > i { background: linear-gradient(#3fd04a, #1f8a28); }
#hud .enemy > i { background: linear-gradient(#e0473a, #8e1f17); }
#hud .rp > i { background: linear-gradient(#4fb6ff, #1d5fa8); }
/* A unit's power bar in the client's PowerBarColor (FrameXML UnitFrame.lua): MANA (0, 0, 1), ENERGY (1, 1, 0). */
#hud .mana > i { background: linear-gradient(#3050ff, #0010c0); }
#hud .mana.energy > i { background: linear-gradient(#ffff50, #b8b800); }
#hud .cast > i { background: linear-gradient(#ffd34a, #c78a10); }
#hud .runes { display: flex; gap: 4px; margin-top: 5px; }
#hud .rune { width: 22px; height: 10px; border-radius: 5px; opacity: .25; }
#hud .rune.ready { opacity: 1; box-shadow: 0 0 6px currentColor; }
#hud .rune.blood { background: #d23b3b; color: #d23b3b; } #hud .rune.frost { background: #4ab3ff; color: #4ab3ff; } #hud .rune.unholy { background: #4fd04f; color: #4fd04f; }
#hud .actions { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); display: flex; gap: 6px; padding: 6px; background: rgba(10,12,16,.7); border: 1px solid #3a3f4a; border-radius: 8px; }
#hud .action { position: relative; width: 46px; height: 46px; border-radius: 5px; border: 1px solid #555; background: #222 center/cover no-repeat; overflow: hidden; }
#hud .action .cd { position: absolute; inset: 0; background: conic-gradient(rgba(0,0,0,.72) var(--cd, 0deg), transparent 0); }
#hud .action .key { position: absolute; top: 1px; right: 3px; font-size: 11px; font-weight: 700; text-shadow: 0 0 3px #000, 0 0 3px #000; }
#hud .action .left { position: absolute; bottom: 1px; left: 0; right: 0; text-align: center; font-size: 13px; font-weight: 700; text-shadow: 0 0 3px #000, 0 0 3px #000; }
#hud .action.unusable { filter: grayscale(.85) brightness(.55); }
#hud .action.far { box-shadow: inset 0 0 0 99px rgba(200,30,30,.35); }
#hud .action.flash { outline: 2px solid #ffd200; }
#hud .raid { position: absolute; left: 14px; top: 170px; display: grid; gap: 3px; }
#hud .member { width: 150px; height: 26px; position: relative; background: #1b1e24; border-radius: 3px; overflow: hidden; border: 1px solid #333; }
#hud .member > i { position: absolute; inset: 0 auto 0 0; display: block; opacity: .85; }
#hud .member > span { position: absolute; inset: 0 6px; display: flex; align-items: center; justify-content: space-between; font-size: 11px; text-shadow: 0 1px 2px #000; }
#hud .member.dead { filter: grayscale(1); opacity: .5; }
#hud .member.aggro { border-color: #ff3b3b; }
#hud .big { position: absolute; left: 0; right: 0; top: 22%; text-align: center; font-size: 72px; font-weight: 800; color: #ffd200; text-shadow: 0 0 12px #000, 0 2px 4px #000; }
#hud .warn { position: absolute; left: 0; right: 0; top: 14%; text-align: center; font-size: 26px; font-weight: 700; color: #ff5a3a; text-shadow: 0 0 8px #000, 0 2px 3px #000; }
#hud .auras { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 5px; }
#hud .aura { position: relative; width: 26px; height: 26px; border-radius: 4px; border: 1px solid #000; background: #222 center/cover; }
#hud .aura.debuff { box-shadow: 0 0 0 1px #c22; }
#hud .aura span { position: absolute; bottom: -1px; right: 1px; font-size: 10px; font-weight: 700; text-shadow: 0 0 2px #000, 0 0 2px #000; }
#hud .member .mark { position: absolute; right: 30px; top: 3px; width: 18px; height: 18px; border-radius: 3px; background: center/cover; }
#hud .chat { position: absolute; left: 50%; top: 31%; transform: translateX(-50%); width: min(820px, 90vw); text-align: center; display: flex; flex-direction: column; gap: 4px; }
#hud .chat div { font-size: 17px; font-weight: 600; text-shadow: 0 0 6px #000, 0 1px 2px #000; transition: opacity .6s; }
#hud .chat .yell { color: #ff4040; } #hud .chat .emote { color: #ffb34a; }
#hud .sound { position: absolute; right: 14px; bottom: 14px; display: flex; align-items: center; gap: 6px; font-size: 12px; padding: 4px 8px; background: rgba(10,12,16,.7); border: 1px solid #3a3f4a; border-radius: 6px; pointer-events: auto; cursor: pointer; }
#hud .order { position: absolute; left: 50%; bottom: 84px; transform: translateX(-50%); background: rgba(10,30,14,.78); border: 1px solid #3c8a46; border-radius: 6px; padding: 5px 12px; font-size: 13px; max-width: 640px; text-align: center; }
`;

export class Hud {
  readonly #labels: Record<string, string>;
  readonly #spells: Map<number, SpellInfo>;
  readonly #els: Record<string, HTMLElement> = {};
  readonly #actions: HTMLElement[] = [];
  #lastWarning = 0;
  #warningUntil = 0;
  #flash = new Map<number, number>();

  readonly #options: HudOptions;
  readonly #iconCache = new Map<string, Promise<string | undefined>>();
  #seenEvents = 0;
  #chat: { el: HTMLElement; until: number }[] = [];

  constructor(root: HTMLElement, options: HudOptions) {
    const { locale, spells, iconUrl } = options;
    this.#options = options;
    this.#labels = LABELS[locale];
    this.#spells = spells;
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    const el = (cls: string, html = "") => { const e = document.createElement("div"); e.className = cls; e.innerHTML = html; root.append(e); return e; };
    this.#els.player = el("frame", `<div class="name"></div><div class="bar hp"><i></i><span></span></div><div class="bar rp" style="height:8px"><i></i></div><div class="runes"></div><div class="auras"></div>`);
    Object.assign(this.#els.player.style, { left: "14px", top: "14px", width: "230px" });
    this.#els.target = el("frame", `<div class="name"></div><div class="bar enemy"><i></i><span></span></div><div class="bar mana" style="height:8px"><i></i><span></span></div><div class="auras"></div>`);
    Object.assign(this.#els.target.style, { left: "262px", top: "14px", width: "230px" });
    this.#els.boss = el("frame", `<div class="name"></div><div class="bar enemy"><i></i><span></span></div><div class="bar mana" style="height:8px"><i></i><span></span></div><div class="bar cast" style="height:14px"><i></i><span></span></div><div class="auras"></div>`);
    Object.assign(this.#els.boss.style, { right: "14px", top: "14px", width: "280px" });
    this.#els.raid = el("raid");
    this.#els.big = el("big");
    this.#els.warn = el("warn");
    this.#els.chat = el("chat");
    if (options.sound) {
      const sound = options.sound;
      const label = document.createElement("label");
      label.className = "sound";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = sound.on;
      box.addEventListener("change", () => sound.set(box.checked));
      // Keys typed while the box has focus belong to the game, not the box.
      box.addEventListener("keydown", (event) => event.preventDefault());
      label.append(box, options.strings.get("ENABLE_SOUND") ?? "ENABLE_SOUND");
      root.append(label);
    }
    this.#els.order = el("order");
    const bar = el("actions interactive");
    BAR.forEach((id, i) => {
      const button = document.createElement("div");
      button.className = "action";
      button.innerHTML = `<div class="cd"></div><div class="key">${i + 1}</div><div class="left"></div>`;
      const spell = DK.kit[id]!.spell;
      button.title = spells.get(spell)?.name ?? id;
      const icon = spells.get(spell)?.icon;
      if (icon) void iconUrl(icon).then((url) => { if (url) button.style.backgroundImage = `url(${url})`; });
      bar.append(button);
      this.#actions.push(button);
    });
    const runes = this.#els.player.querySelector(".runes")!;
    for (const kind of DK.runeKinds) { const r = document.createElement("div"); r.className = `rune ${kind}`; runes.append(r); }
  }

  #setIcon(el: HTMLElement, spell: number): void {
    const icon = this.#options.spells.get(spell)?.icon;
    if (!icon) return;
    let url = this.#iconCache.get(icon);
    if (!url) { url = this.#options.iconUrl(icon); this.#iconCache.set(icon, url); }
    void url.then((u) => { if (u) el.style.backgroundImage = `url(${u})`; });
  }

  /** A frame's auras as their spells' icons with the seconds left; an enemy's outlined red. */
  #auras(frame: HTMLElement, unit: Unit, time: number): void {
    const row = frame.querySelector(".auras") as HTMLElement;
    const shown = unit.auras.filter((a) => this.#options.spells.has(a.spell));
    while (row.childElementCount > shown.length) row.lastElementChild!.remove();
    shown.forEach((aura, i) => {
      let el = row.children[i] as HTMLElement | undefined;
      if (!el || el.dataset.spell !== String(aura.spell)) {
        const fresh = document.createElement("div");
        fresh.className = "aura";
        fresh.dataset.spell = String(aura.spell);
        fresh.title = this.#options.spells.get(aura.spell)?.name ?? "";
        fresh.innerHTML = "<span></span>";
        this.#setIcon(fresh, aura.spell);
        if (el) el.replaceWith(fresh); else row.append(fresh);
        el = fresh;
      }
      el.classList.toggle("debuff", unit.kind !== "player");
      const left = aura.until - time;
      (el.firstElementChild as HTMLElement).textContent = Number.isFinite(left) && left < 60000 ? String(Math.ceil(left / 1000)) : "";
    });
  }

  /** The button lights up when pressed (also when the press was refused). */
  pressed(n: number, now: number): void { this.#flash.set(n, now + 150); }

  update(world: World, me: Unit | undefined, now: number): void {
    const boss = world.units.find((u) => u.kind === "boss")!;
    const bar = (frame: HTMLElement, selector: string, value: number, max: number, text: string) => {
      const b = frame.querySelector(selector) as HTMLElement;
      (b.firstElementChild as HTMLElement).style.width = `${max > 0 ? Math.max(0, Math.min(1, value / max)) * 100 : 0}%`;
      const span = b.querySelector("span");
      if (span) span.textContent = text;
    };
    // A unit's mana under its health, only for a unit that has some (Unit.power: her Mana Barrier).
    const mana = (frame: HTMLElement, unit: Unit) => {
      const el = frame.querySelector(".mana") as HTMLElement;
      el.classList.toggle("energy", unitDef(world, unit)?.power === "energy");
      el.style.display = unit.power === undefined ? "none" : "";
      if (unit.power === undefined) return;
      const max = unit.maxPower ?? unit.power;
      bar(frame, ".mana", unit.power, max, `${max > 0 ? ((unit.power / max) * 100).toFixed(1) : "0"} %`);
    };
    const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1000)}k` : `${Math.round(n)}`);

    // The player.
    const player = this.#els.player!;
    player.hidden = !me;
    if (me) {
      const s = DK.state(me);
      (player.querySelector(".name") as HTMLElement).innerHTML = `<span style="color:${CLASS_COLOR[me.cls ?? ""]}">${me.name}</span><span>${fmt(me.hp)}</span>`;
      bar(player, ".hp", me.hp, me.maxHp, `${Math.round((me.hp / me.maxHp) * 100)} %`);
      bar(player, ".rp", s.rp, 100, "");
      player.querySelectorAll(".rune").forEach((r, i) => r.classList.toggle("ready", s.runes[i]! <= world.time));
      this.#auras(player, me, world.time);
      // The action bar.
      BAR.forEach((id, i) => {
        const button = this.#actions[i]!;
        const ability = DK.kit[id]!;
        const cd = Math.max(s.cooldowns[id] ?? 0, ability.gcd ? s.gcdUntil : 0) - world.time;
        const total = (s.cooldowns[id] ?? 0) - world.time > 0 ? ability.cooldown : 1500;
        (button.querySelector(".cd") as HTMLElement).style.setProperty("--cd", `${cd > 0 ? (cd / total) * 360 : 0}deg`);
        (button.querySelector(".left") as HTMLElement).textContent = (s.cooldowns[id] ?? 0) - world.time > 1500 ? `${Math.ceil(((s.cooldowns[id] ?? 0) - world.time) / 1000)}` : "";
        const runesOk = ability.runes.every((kind) => DK.runeKinds.some((k, j) => k === kind && s.runes[j]! <= world.time));
        button.classList.toggle("unusable", !runesOk || (ability.rp > 0 && s.rp < ability.rp));
        const target = me.target === null ? undefined : world.units[me.target];
        const far = ability.range !== null && target ? dist(me.pos, target.pos) > (ability.range === 0 ? me.combatReach + target.combatReach + 4 / 3 : ability.range + me.combatReach + target.combatReach) : false;
        button.classList.toggle("far", far);
        button.classList.toggle("flash", (this.#flash.get(i + 1) ?? 0) > now);
      });
      // The player's order from the plan: where to stand, and the owner's note.
      const order = world.run?.orders[me.id];
      const order_ = this.#els.order!;
      order_.hidden = !order;
      if (order) {
        const off = dist(me.pos, order.spot);
        const words = order.rule
          ? world.playbook?.mechanics?.find((m) => m.id === order.rule)?.notes
          : world.playbook?.phases.find((p) => p.id === order.stage)?.places[order.slot]?.notes;
        const note = words?.[this.#options.locale] ?? "";
        order_.textContent = `${this.#labels.yourSpot}: ${off <= order.leash ? this.#labels.onSpot : `${off.toFixed(0)} ${this.#labels.away}`}${note ? ` — ${note}` : ""}`;
      }
    }

    // The target.
    const targetUnit = me && me.target !== null ? world.units[me.target] : undefined;
    const target = this.#els.target!;
    target.hidden = !targetUnit;
    if (targetUnit) {
      (target.querySelector(".name") as HTMLElement).innerHTML = `<span>${this.#options.nameOf(targetUnit)}</span><span>${fmt(targetUnit.hp)}</span>`;
      this.#auras(target, targetUnit, world.time);
      bar(target, ".enemy", targetUnit.hp, targetUnit.maxHp, `${((targetUnit.hp / targetUnit.maxHp) * 100).toFixed(0)} %`);
      mana(target, targetUnit);
    }

    // The boss and his cast.
    const bossFrame = this.#els.boss!;
    const bossTarget = boss.target === null ? "" : world.units[boss.target]?.name ?? "";
    (bossFrame.querySelector(".name") as HTMLElement).innerHTML = `<span>${this.#options.nameOf(boss)}</span><span style="opacity:.8">${bossTarget}</span>`;
    this.#auras(bossFrame, boss, world.time);
    bar(bossFrame, ".enemy", boss.hp, boss.maxHp, `${((boss.hp / boss.maxHp) * 100).toFixed(1)} %`);
    mana(bossFrame, boss);
    const cast = boss.cast;
    const castBar = bossFrame.querySelector(".cast") as HTMLElement;
    castBar.style.visibility = cast ? "visible" : "hidden";
    if (cast) {
      const total = eventsOf(world.events, "cast").findLast?.((e) => e.unit === boss.id)?.ms ?? 3000;
      bar(bossFrame, ".cast", total - (cast.until - world.time), total, this.#spells.get(cast.spell)?.name ?? "");
    }

    // The raid.
    const raid = this.#els.raid!;
    const members = inWorld(world).filter((u) => u.kind === "player");
    if (raid.childElementCount !== members.length) {
      raid.innerHTML = "";
      for (const m of members) { const e = document.createElement("div"); e.className = "member"; e.innerHTML = `<i style="background:${CLASS_COLOR[m.cls ?? ""]}"></i><span><b></b><em></em></span>`; raid.append(e); }
    }
    members.forEach((m, i) => {
      const e = raid.children[i] as HTMLElement;
      (e.firstElementChild as HTMLElement).style.width = `${(m.hp / m.maxHp) * 100}%`;
      (e.querySelector("b") as HTMLElement).textContent = m.name + (m.id === me?.id ? " ★" : "");
      (e.querySelector("em") as HTMLElement).textContent = m.alive ? `${Math.round((m.hp / m.maxHp) * 100)}%` : "†";
      e.classList.toggle("dead", !m.alive);
      e.classList.toggle("aggro", boss.target === m.id);
      // Impaled: the spike's mark on the member (69065, its icon from Spell.dbc).
      const impaled = m.auras.some((a) => a.spell === 69065);
      let mark = e.querySelector(".mark") as HTMLElement | null;
      if (impaled && !mark) { mark = document.createElement("div"); mark.className = "mark"; e.append(mark); this.#setIcon(mark, 69065); }
      if (!impaled && mark) mark.remove();
    });

    // The countdown, then the boss's casts as warnings (the spell's own name, as the raid warning).
    const run = world.run;
    const big = this.#els.big!;
    big.textContent = run?.counting && run.announced > 0 ? String(run.announced) : "";
    const casts = eventsOf(world.events, "cast");
    const latest = casts.at(-1);
    if (latest && latest.t !== this.#lastWarning && latest.unit === boss.id) {
      this.#lastWarning = latest.t;
      this.#els.warn!.textContent = this.#spells.get(latest.spell)?.name ?? "";
      this.#warningUntil = now + 3000;
    }
    if (now > this.#warningUntil) this.#els.warn!.textContent = "";

    // The boss's yells and emotes as the client shows them ("%s schreit: ...", GlobalStrings), with the
    // voice when sound is on; a group's variant by the event's time (the stream stays the source).
    const events = world.events;
    for (; this.#seenEvents < events.length; this.#seenEvents++) {
      const event = events[this.#seenEvents]!;
      if (event.e !== "say") continue;
      const speaking = world.units[event.unit];
      const entry = speaking && this.#options.entryOf(speaking);
      const group = this.#options.texts.filter((t) => t.creature === entry && t.group === event.text);
      if (!group.length) continue;
      const text = group[Math.floor(event.t / 50) % group.length]!;
      // Every text has both languages (checked when the page loads them): never the other one.
      const line = text[this.#options.locale];
      const speaker = this.#options.nameOf(world.units[event.unit]!);
      const div = document.createElement("div");
      if (text.type === 41 || text.type === 16) { div.className = "emote"; div.textContent = line.replace("%s", speaker); }
      else { div.className = "yell"; div.textContent = (this.#options.strings.get(text.type === 14 ? "CHAT_MONSTER_YELL_GET" : "CHAT_MONSTER_SAY_GET") ?? "%s: ").replace("%s", speaker) + line; }
      this.#els.chat!.append(div);
      this.#chat.push({ el: div, until: now + 6000 });
      if (text.sound) this.#options.voice?.(text.sound);
    }
    for (const line of this.#chat) if (now > line.until) { line.el.style.opacity = "0"; if (now > line.until + 700) line.el.remove(); }
    this.#chat = this.#chat.filter((line) => now <= line.until + 700);
  }
}
