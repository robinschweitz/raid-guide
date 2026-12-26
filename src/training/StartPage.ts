// The training's start page (decision 2 of the client review: a start page instead of login and
// character select): boss, character or watching, difficulty, start point, language. Game text from
// game data: GlobalStrings for the standard words, ChrClasses and TalentTab for classes and specs,
// Spell.dbc for the start points' mechanics, AzerothCore's locale tables for the boss; our own labels
// in both locales (docs/BROWSER-TEXT.md).

import type { ClientLocale } from "../locale/ClientLocale.ts";
import type { Strings } from "./GlobalStrings.ts";
import type { World } from "../engine/types.ts";
import { sizeOf, type RaidSize } from "../engine/raid.ts";

/**
 * `slot`, `cls` and `spec`: the human's character, by the playbook's slot, the engine's class key (scenario.ts controlledClass) and the
 * spec's name (specs.ts SpecDef.spec, scenario.ts controlledSpec).
 */
export interface StartChoice { boss: string; mode: "play" | "watch"; slot: string; cls: string; spec: string; difficulty: World["difficulty"]; start: string; locale: ClientLocale; standIn?: string }

export interface StartCharacter {
  slot: string;
  /**
   * The engine's class key (Unit.cls: deathknight, paladin, mage, druid, priest): a slot may hold several classes (healers: priest and
   * druid, both playable since S7c2).
   */
  cls: string;
  /**
   * The spec's name (specs.ts SpecDef.spec; startCharacters.ts startSpecs lists every spec of SPECS, a class and role's default first): a
   * class and role may have several, each its own character.
   */
  spec: string;
  /** Localized class and spec names (ChrClasses.dbc, TalentTab.dbc) and the spec's icon. */
  className: string;
  specName: string;
  icon: string | undefined;
  /** GlobalStrings TANK / HEALER / DAMAGER. */
  role: string;
  color: string;
  playable: boolean;
  /**
   * The raid member the character replaces when the raid holds none of its class and role (raid.ts standInOf [Fable, 11 Dec 2026]): his
   * name and his class's localized name, shown on the button; absent when the character takes its own member.
   */
  replaces?: { name: string; className: string };
  /** The raid role the run's address carries for a stand-in (role=). */
  raidRole: string;
}

export interface StartPageData {
  locale: ClientLocale;
  strings: Strings;
  /** The raid (Map.dbc) and the boss (creature_template_locale), localized. */
  raidName: string;
  bossName: string;
  /** The bosses there are (the boss registry), by their localized names; the page shows `boss`'s. */
  bosses: readonly { id: string; name: string }[];
  boss: string;
  /** The boss's own start points after the pull, with their localized names (Spell.dbc or our words). */
  starts: readonly { id: string; name: string }[];
  /** The characters by raid size (raid.ts sizeOf): a stand-in replaces a member of that size's raid. */
  characters: Readonly<Record<RaidSize, StartCharacter[]>>;
  background: string | undefined;
  iconUrl(icon: string): Promise<string | undefined>;
  initial: Partial<StartChoice>;
}

/** Our own labels (enGB and deDE). */
const OWN: Record<ClientLocale, Record<string, string>> = {
  enGB: { title: "Raid training", play: "Play", watch: "Watch (bots only)", startPoint: "Start point", boss: "Boss", pull: "Pull", soon: "soon", tactics: "Edit tactics", replaces: "replaces" },
  deDE: { title: "Raidtraining", play: "Spielen", watch: "Zuschauen (nur Bots)", startPoint: "Startpunkt", boss: "Boss", pull: "Pull", soon: "bald", tactics: "Taktik bearbeiten", replaces: "ersetzt" },
};

const CSS = `
#start { position: fixed; inset: 0; display: flex; overflow-y: auto; background: #050608 center/cover no-repeat; font: 14px system-ui, sans-serif; color: #e8e8e8; pointer-events: auto; }
#start::before { content: ""; position: fixed; inset: 0; background: radial-gradient(ellipse at center, rgba(0,0,0,.35), rgba(0,0,0,.85)); }
#start .card { position: relative; box-sizing: border-box; margin: auto; width: min(820px, 94vw); background: rgba(12,15,20,.86); border: 1px solid #4a5260; border-radius: 12px; padding: 26px 30px; box-shadow: 0 10px 40px rgba(0,0,0,.6); }
#start h1 { margin: 0 0 4px; font-size: 28px; letter-spacing: .5px; color: #ffd200; text-shadow: 0 2px 6px #000; }
#start .sub { color: #9aa4b2; margin-bottom: 18px; }
#start h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 1.2px; color: #8fb3d9; margin: 18px 0 8px; }
#start .row { display: flex; flex-wrap: wrap; gap: 8px; }
#start button.choice { display: flex; align-items: center; gap: 10px; padding: 9px 14px; background: #1a1f27; color: #ddd; border: 1px solid #3a414d; border-radius: 8px; cursor: pointer; font: inherit; }
#start button.choice:hover:not(:disabled) { border-color: #8fb3d9; }
#start button.choice[aria-pressed="true"] { border-color: #ffd200; background: #2a2614; color: #fff; box-shadow: 0 0 0 1px #ffd200 inset; }
#start button.choice:disabled { opacity: .45; cursor: default; }
#start .icon { width: 34px; height: 34px; border-radius: 6px; background: #222 center/cover; flex: none; }
#start .meta { display: flex; flex-direction: column; text-align: left; line-height: 1.25; }
#start .meta small { color: #9aa4b2; }
#start .go { margin-top: 24px; display: flex; justify-content: space-between; align-items: center; }
#start .go button { font: 600 16px system-ui, sans-serif; padding: 11px 34px; border-radius: 8px; border: 1px solid #ffd200; background: linear-gradient(#ffdf4a, #c99700); color: #1b1300; cursor: pointer; }
#start .go button.secondary { background: #1a1f27; color: #ddd; border-color: #4a5260; font-weight: 500; }
#start .locale button { font: 12px system-ui, sans-serif; padding: 4px 9px; margin-right: 4px; background: #1a1f27; color: #ccc; border: 1px solid #3a414d; border-radius: 4px; cursor: pointer; }
#start .locale button[aria-pressed="true"] { color: #ffd200; border-color: #ffd200; }
`;

export function showStartPage(root: HTMLElement, data: StartPageData): Promise<StartChoice> {
  const own = OWN[data.locale];
  // GlobalStrings' text; a missing one is an error, never its key (decision 10).
  const g = (key: string) => { const text = data.strings.get(key); if (text === undefined) throw new Error(`GlobalStrings has no ${key}`); return text; };
  const initialSize = sizeOf(data.initial.difficulty ?? "10n");
  const first = data.characters[initialSize].find((c) => c.playable && (data.initial.slot === undefined || c.slot === data.initial.slot) && (data.initial.cls === undefined || c.cls === data.initial.cls)
    && (data.initial.spec === undefined || c.spec === data.initial.spec));
  const canPlay = data.characters[initialSize].some(c => c.playable);
  // An address's spec no playable character has is an error, never another spec.
  if (!first && (canPlay || data.initial.spec !== undefined)) throw new Error(`no playable character for slot ${data.initial.slot}, class ${data.initial.cls} and spec ${data.initial.spec}`);
  const choice: StartChoice = {
    boss: data.boss,
    mode: canPlay ? data.initial.mode ?? "play" : "watch", slot: first?.slot ?? "", cls: first?.cls ?? "", spec: first?.spec ?? "", difficulty: data.initial.difficulty ?? "10n",
    start: data.initial.start ?? "pull", locale: data.locale, ...(first?.replaces ? { standIn: first.raidRole } : {}),
  };
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  const page = document.createElement("div");
  page.id = "start";
  if (data.background) page.style.backgroundImage = `url(${data.background})`;
  root.append(page);

  return new Promise((resolve) => {
    const render = () => {
      page.innerHTML = "";
      const card = document.createElement("div");
      card.className = "card";
      card.innerHTML = `<h1>${own.title}</h1><div class="sub">${data.raidName} · ${data.bossName}</div>`;
      const section = (title: string) => { const h = document.createElement("h2"); h.textContent = title; card.append(h); const row = document.createElement("div"); row.className = "row"; card.append(row); return row; };
      const button = (row: HTMLElement, label: string, pressed: boolean, onClick: () => void, sub?: string, icon?: string, disabled = false) => {
        const b = document.createElement("button");
        b.className = "choice";
        b.setAttribute("aria-pressed", String(pressed));
        b.disabled = disabled;
        if (icon !== undefined) { const i = document.createElement("div"); i.className = "icon"; void data.iconUrl(icon).then((url) => { if (url) i.style.backgroundImage = `url(${url})`; }); b.append(i); }
        const meta = document.createElement("div");
        meta.className = "meta";
        meta.innerHTML = `<span></span>${sub ? "<small></small>" : ""}`;
        meta.querySelector("span")!.textContent = label;
        if (sub) meta.querySelector("small")!.textContent = sub;
        b.append(meta);
        b.addEventListener("click", () => { onClick(); render(); });
        row.append(b);
      };
      // The boss: another one is another page (his starts, names and room), as another language is.
      const boss = section(own.boss!);
      for (const b of data.bosses) button(boss, b.name, b.id === data.boss, () => { if (b.id !== data.boss) { page.remove(); style.remove(); resolve({ ...choice, boss: b.id }); } });
      const mode = section(g("MODE"));
      button(mode, own.play!, choice.mode === "play", () => { choice.mode = "play"; }, undefined, undefined, !canPlay);
      button(mode, own.watch!, choice.mode === "watch", () => { choice.mode = "watch"; });
      if (choice.mode === "play") {
        const characters = section(`${g("CHARACTER")} · ${g("ROLE")}`);
        for (const c of data.characters[sizeOf(choice.difficulty)]) {
          const note = !c.playable ? `${c.role} (${own.soon})` : c.replaces ? `${c.role} · ${own.replaces} ${c.replaces.name} (${c.replaces.className})` : c.role;
          button(characters, `${c.specName} – ${c.className}`, choice.slot === c.slot && choice.cls === c.cls && choice.spec === c.spec, () => {
            choice.slot = c.slot; choice.cls = c.cls; choice.spec = c.spec;
            if (c.replaces) choice.standIn = c.raidRole; else delete choice.standIn;
          }, note, c.icon, !c.playable);
        }
      }
      const difficulty = section(g("RAID_DIFFICULTY"));
      // The four modes (GlobalStrings RAID_DIFFICULTY1–4). Another size keeps the chosen class and spec, in that size's slot and stand-in.
      const modes: [World["difficulty"], string][] = [["10n", "RAID_DIFFICULTY1"], ["25n", "RAID_DIFFICULTY2"], ["10h", "RAID_DIFFICULTY3"], ["25h", "RAID_DIFFICULTY4"]];
      for (const [mode, key] of modes) button(difficulty, g(key), choice.difficulty === mode, () => {
        choice.difficulty = mode;
        const list = data.characters[sizeOf(mode)];
        const c = list.find((x) => x.playable && x.cls === choice.cls && x.spec === choice.spec) ?? list.find((x) => x.playable);
        if (!c) return;
        choice.slot = c.slot; choice.cls = c.cls; choice.spec = c.spec;
        if (c.replaces) choice.standIn = c.raidRole; else delete choice.standIn;
      });
      const start = section(own.startPoint!);
      button(start, own.pull!, choice.start === "pull", () => { choice.start = "pull"; });
      for (const s of data.starts) button(start, s.name, choice.start === s.id, () => { choice.start = s.id; });
      const go = document.createElement("div");
      go.className = "go";
      const locales = document.createElement("div");
      locales.className = "locale";
      locales.append(`${g("LANGUAGE")}: `);
      for (const locale of ["deDE", "enGB"] as const) {
        const b = document.createElement("button");
        b.textContent = locale;
        b.setAttribute("aria-pressed", String(locale === data.locale));
        b.addEventListener("click", () => { if (locale !== data.locale) resolve({ ...choice, locale }); });
        locales.append(b);
      }
      const startButton = document.createElement("button");
      startButton.textContent = g("START");
      startButton.addEventListener("click", () => { page.remove(); style.remove(); resolve(choice); });
      // The tactics editor (src/tactics): the plan the bots follow, with a live simulation.
      const tactics = document.createElement("button");
      tactics.className = "secondary";
      tactics.textContent = own.tactics!;
      tactics.addEventListener("click", () => { location.href = `/tactics.html?locale=${data.locale}&boss=${choice.boss}&start=${choice.start}&mode=${choice.difficulty}`; });
      const buttons = document.createElement("div");
      buttons.style.display = "flex"; buttons.style.gap = "10px";
      buttons.append(tactics, startButton);
      go.append(locales, buttons);
      card.append(go);
      page.append(card);
    };
    render();
  });
}
