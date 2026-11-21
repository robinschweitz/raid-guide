# Boss Module, Plan C1: Names and Texts from the Module

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A boss's texts come from his module:
- creature names and yells;
- the editor's trigger, rule and reaction labels, our own words with game names filled in;
- what the pages show of his spells: cast bars, swings left out, timeline marks, HUD spells, icons.

The three text fallbacks become errors (owner's decision 10), and a test fails on any module text missing a language. All 36 reference runs stay identical; no engine behaviour changes.

**Architecture:**
- Spec step 6 ([docs/superpowers/specs/2026-11-21-boss-module-design.md](../specs/2026-11-21-boss-module-design.md) §3 "Starts, room, cap, checks, text"; §5 question 10). It builds on B3 (commit 16a909a).
- Our own words name game things by placeholder: `{spell:69076}` is a spell's name from Spell.dbc, `{unit:36619}` a creature's from AzerothCore's locale table. `src/engine/names.ts` fills them; a name not loaded is an error.
- Marrowgar's `texts.json` moves into his module's folder.
- The yells are matched by the speaking unit's entry, not one fixed creature.
- The summary's checks and the reasons' words ("spike", "fire") stay for plan C2's format change, and with them `GameNames`' Marrowgar fields (`boneStorm`, `coldflame`, `boneSpike`).

**Tech Stack:** TypeScript (strict, `exactOptionalPropertyTypes`, `noUnusedLocals`, `resolveJsonModule` through `with { type: "json" }`), `node --test`, `node tools/golden.ts`.

**Commits:** only with the owner's go-ahead (AGENTS.md); otherwise leave the changes in the working tree.

---

## File structure

| File | Change | Responsibility |
| --- | --- | --- |
| `src/engine/names.ts` | create | `fillNames`, `creatureName`, `spellsNamed`, `moduleWords`. |
| `src/engine/boss.ts` | modify | `BossText`, `BossTexts`, `ShowDef`; `label` on triggers, rules and reactions; `BossModule.show`, `.texts`. |
| `src/engine/bosses/marrowgar/texts.json` | move | from `src/training/data/marrowgar.texts.json`. |
| `src/engine/bosses/marrowgar/index.ts` | modify | His labels, show and texts. |
| `src/tactics/{main,TacticsPage,Editor,Lists,Inspector,TopBar,castBar,casts,Timeline,MapCanvas,Map3D,FrameVisuals,labels}.ts` | modify | Names, labels and show from the module; the GlobalStrings fallback becomes an error. |
| `src/training/{main,Hud}.ts` | modify | Names, yells by entry, HUD spells; two fallbacks become errors. |
| `tools/boss-texts.ts` | modify | Writes into the module's folder; a missing deDE row is an error. |
| `tests/engine-names.test.ts` | create | Placeholders, names, both languages for every module text. |
| `tests/tactics-casts.test.ts`, `tests/engine-conditions.test.ts` | modify | The module's casts; the test module's new fields. |

---

### Task 1: Names, texts and show in the module

**Files:**
- Create: `src/engine/names.ts`
- Modify: `src/engine/boss.ts`
- Move: `src/training/data/marrowgar.texts.json` → `src/engine/bosses/marrowgar/texts.json`
- Modify: `src/engine/bosses/marrowgar/index.ts`
- Modify: `tests/engine-conditions.test.ts` (the test module)
- Test: `tests/engine-names.test.ts`

- [ ] **Step 1: Write the tests**

`tests/engine-names.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { creatureName, fillNames, moduleWords, spellsNamed } from "../src/engine/names.ts";
import { BOSSES, bossOf } from "../src/engine/bosses/index.ts";

const names = { spell: (id: number) => `S${id}`, creature: (entry: number) => `C${entry}` };

test("placeholders take a spell's and a creature's name; a name not loaded is an error", () => {
  assert.equal(fillNames("{spell:69076} is on him; a {unit:36619} stands", names), "S69076 is on him; a C36619 stands");
  assert.equal(fillNames("plain", names), "plain");
  assert.throws(() => fillNames("{spell:1}", { ...names, spell: () => { throw new Error("spell 1 not loaded"); } }), /spell 1 not loaded/);
});

test("a creature's name comes from the module's texts, in the reader's language", () => {
  const module = bossOf("marrowgar");
  assert.equal(creatureName(module, 36612, "enGB"), "Lord Marrowgar");
  assert.equal(creatureName(module, 36612, "deDE"), "Lord Mark'gar");
  assert.throws(() => creatureName(module, 1, "deDE"), /boss module "marrowgar" has no name for creature 1/);
});

test("the spells a module's pages name: its casts, HUD spells, icons and every {spell:…} in its words", () => {
  const ids = spellsNamed(bossOf("marrowgar"));
  for (const id of [69076, 69057, 69140, 72705, 69065, 26662, 69062]) assert.ok(ids.includes(id), String(id));
});

test("every text of every boss module has both languages (decision 10: never half)", () => {
  for (const module of Object.values(BOSSES)) {
    const half = moduleWords(module).filter(({ words }) => !words.enGB.trim() || !words.deDE.trim()).map(({ path }) => path);
    assert.deepEqual(half, [], module.id);
    for (const yell of module.texts.yells) assert.ok(yell.enGB.trim() && yell.deDE.trim(), `${module.id} yell ${yell.creature}/${yell.group}/${yell.id}`);
  }
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-names.test.ts`
Expected: FAIL, `Cannot find module '…/src/engine/names.ts'`.

- [ ] **Step 3: The types in `boss.ts`**

In `src/engine/boss.ts`, add after `UnitDef`:

```ts
/** A yell or emote (AzerothCore's creature_text with broadcast_text in both locales; tools/boss-texts.ts). */
export interface BossText { creature: number; group: number; id: number; type: number; sound: number; enGB: string; deDE: string }

/** His texts: creature names by entry (creature_template_locale) and yells. */
export interface BossTexts {
  names: Readonly<Record<string, Words>>;
  yells: readonly BossText[];
}

/** What the pages show of his spells. */
export interface ShowDef {
  /** Spells an enemy's cast bar shows (its name and icon are loaded). */
  casts: readonly number[];
  /** His swings that are spells, never shown as casts (Marrowgar's Bone Slice). */
  swings: readonly number[];
  /** Spells the training HUD names (his casts, the auras it shows). */
  hud: readonly number[];
  /** The timeline's marks for his casts: a coloured bar over the cast time, or an icon. */
  timeline: readonly ({ spell: number; mark: "bar"; color: string } | { spell: number; mark: "icon"; icon: string })[];
  /** Icons by key and the spell whose icon they are (the editor draws a spike as Impale's). */
  icons: Readonly<Record<string, number>>;
}
```

Add `label: Words;` (with a doc line `/** Our words for the editor, with {spell:…} and {unit:…} for game names. */`) to `TriggerDef`, `MechanicDef` and `ReactionDef`. In `interface BossModule`, after `cap`, add:

```ts
  show: ShowDef;
  texts: BossTexts;
```

- [ ] **Step 4: Write `src/engine/names.ts`**

```ts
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

/** Every one of our words a module carries, with a path for the locale test. */
export function moduleWords(module: BossModule): { path: string; words: Words }[] {
  const all: { path: string; words: Words }[] = [];
  for (const t of module.triggers) all.push({ path: `triggers.${t.id}`, words: t.label });
  for (const [id, m] of Object.entries(module.mechanics)) all.push({ path: `mechanics.${id}`, words: m.label });
  for (const [id, r] of Object.entries(module.reactions)) all.push({ path: `reactions.${id}`, words: r.label });
  for (const s of module.starts) if (s.label && "words" in s.label) all.push({ path: `starts.${s.id}`, words: s.label.words });
  module.room.lines.forEach((line, i) => all.push({ path: `room.lines.${i}`, words: line.label }));
  for (const [entry, words] of Object.entries(module.texts.names)) all.push({ path: `texts.names.${entry}`, words });
  return all;
}

/** The spells whose names (and icons) a module's pages load: casts, HUD spells, icons, starts and every {spell:…}. */
export function spellsNamed(module: BossModule): number[] {
  const ids = new Set<number>([...module.show.casts, ...module.show.hud, ...Object.values(module.show.icons)]);
  for (const s of module.starts) if (s.label && "spell" in s.label) ids.add(s.label.spell);
  for (const { words } of moduleWords(module))
    for (const text of Object.values(words)) for (const m of text.matchAll(PLACEHOLDER)) if (m[1] === "spell") ids.add(Number(m[2]));
  return [...ids];
}
```

- [ ] **Step 5: Move the texts and fill Marrowgar's module**

```powershell
git mv src/training/data/marrowgar.texts.json src/engine/bosses/marrowgar/texts.json
```

In `src/engine/bosses/marrowgar/index.ts`, add to the imports:

```ts
import texts from "./texts.json" with { type: "json" };
```

Give each trigger its label (the editor's old texts, `{storm}` → `{spell:69076}`, `{spike}` → `{unit:36619}`):

```ts
    {
      id: "storm-soon", lead: 5,
      label: { enGB: "The seconds before his {spell:69076} cast, and the cast", deDE: "Die Sekunden vor seinem Wirken von {spell:69076}, und das Wirken" },
      when: { any: [{ casting: "boneStorm" }, { all: [{ not: { aura: "boneStorm" } }, { engaged: true }, { timer: "warnBoneStorm", within: "lead" }] }] },
    },
    { id: "storm-cast", edge: true, label: { enGB: "He casts {spell:69076}", deDE: "Er wirkt {spell:69076}" }, when: { casting: "boneStorm" } },
    {
      id: "storm-first", edge: true,
      label: { enGB: "{spell:69076} is on him and his first charge has not arrived", deDE: "{spell:69076} ist auf ihm, und sein erster Ansturm ist noch nicht angekommen" },
      when: { all: [{ aura: "boneStorm" }, { counter: "charges", below: 1 }] },
    },
    { id: "storm", edge: true, label: { enGB: "{spell:69076} is on him", deDE: "{spell:69076} ist auf ihm" }, when: { aura: "boneStorm" } },
    {
      id: "after-storm", label: { enGB: "The 10 seconds after {spell:69076}", deDE: "Die 10 Sekunden nach {spell:69076}" },
      when: { all: [{ not: { aura: "boneStorm" } }, { ended: "boneStorm", within: 10 }] },
    },
    { id: "spikes", label: { enGB: "A {unit:36619} stands", deDE: "Ein {unit:36619} steht" }, when: { alive: "spike" } },
```

Replace `mechanics` and `reactions` with:

```ts
  mechanics: {
    "far-spike": {
      rule: "reach", unit: "spike",
      label: {
        enGB: "A {unit:36619} these slots cannot hit from their spot: they go into range, kill it and go back. The rule wins over the stage.",
        deDE: "Ein {unit:36619}, den diese Gruppen von ihrem Platz aus nicht treffen: Sie gehen in Reichweite, töten ihn und gehen zurück. Die Regel gilt vor der Phase.",
      },
    },
  },
  reactions: { disengage: { capability: "disengage", on: "pursuit", label: { enGB: "Disengage out of the charge", deDE: "Rückzug aus dem Ansturm" } } },
```

(Copy the deDE rule text exactly from `src/tactics/labels.ts`'s `ruleKinds["far-spike"]` with `{spike}` → `{unit:36619}`; the line above shows its start.)

and after `cap`, add:

```ts
  // His casts with cast bars; Bone Slice is his melee swing, every swing, not a cast the raid reacts to
  // (l.259–268); the HUD names his casts and the auras it shows (Impaled, Berserk); the timeline marks
  // Bone Storm's cast as a red bar and the spikes' cast with Impale's icon (the spell that raises a spike).
  show: {
    casts: [MARROWGAR.spells.boneStorm, MARROWGAR.spells.boneSpikeGraveyard, MARROWGAR.spells.coldflame, MARROWGAR.spells.coldflameStorm],
    swings: [MARROWGAR.spells.boneSlice],
    hud: [MARROWGAR.spells.boneStorm, MARROWGAR.spells.boneSpikeGraveyard, MARROWGAR.spells.impaled, MARROWGAR.spells.berserk],
    timeline: [
      { spell: MARROWGAR.spells.boneStorm, mark: "bar", color: "#ff6b6b" },
      { spell: MARROWGAR.spells.boneSpikeGraveyard, mark: "icon", icon: "spike" },
    ],
    icons: { spike: MARROWGAR.spells.impale },
  },
  texts: { names: texts.names, yells: texts.texts },
```

In `tests/engine-conditions.test.ts`, give the test module's trigger a label (`label: { enGB: "After", deDE: "Danach" },`) and add after `cap`:

```ts
  show: { casts: [], swings: [], hud: [], timeline: [], icons: {} },
  texts: { names: {}, yells: [] },
```

- [ ] **Step 6: Check**

Run: `npx tsc --noEmit -p .`
Expected: errors only where the pages still import `src/training/data/marrowgar.texts.json` (`src/tactics/main.ts`, `src/training/main.ts`). Point both imports at `../engine/bosses/marrowgar/texts.json` for now; Task 2 and Task 3 replace them. Then no output.

Run: `node --test tests/engine-names.test.ts` → PASS, 4 tests. Run: `node tools/golden.ts` → `all 36 runs identical`.

- [ ] **Step 7: Commit (with the owner's go-ahead)**

```powershell
git add src/engine tests/engine-names.test.ts tests/engine-conditions.test.ts src/tactics/main.ts src/training/main.ts
git commit -m "Names and texts in the boss module: labels with game-name placeholders, show, texts.json moved"
```

---

### Task 2: The tactics editor's names and labels from the module

**Files:**
- Modify: `src/tactics/Editor.ts` (`GameNames`, `triggerLabel`)
- Modify: `src/tactics/main.ts:36-70`
- Modify: `src/tactics/TacticsPage.ts` (`triggerLabel`)
- Modify: `src/tactics/Lists.ts:60`, `src/tactics/Inspector.ts:129, 169, 208`
- Modify: `src/tactics/castBar.ts`, `src/tactics/casts.ts`, `src/tactics/Timeline.ts:88-97`, `src/tactics/MapCanvas.ts`, `src/tactics/Map3D.ts`, `src/tactics/FrameVisuals.ts:101`, `src/tactics/TopBar.ts`
- Modify: `src/tactics/labels.ts` (the module's labels go)
- Modify: `tests/tactics-casts.test.ts`

- [ ] **Step 1: `GameNames` looks names up**

In `src/tactics/Editor.ts`, make `GameNames` extend the lookup and add `triggerLabel` to `Editor`:

```ts
import type { GameNameLookup } from "../engine/names.ts";

export interface GameNames extends GameNameLookup {
  boss: string;
  boneStorm: string;
  boneSpikes: string;
  coldflame: string;
  boneSpike: string;
  /** GlobalStrings RAID_DIFFICULTY1 / RAID_DIFFICULTY3 (10 normal / heroic). */
  normal: string;
  heroic: string;
  /** The names of the spells the module's pages name (names.ts spellsNamed), from Spell.dbc. */
  spells: ReadonlyMap<number, string>;
}
```

(The Marrowgar fields stay until plan C2 moves the summary's checks into the module.) In `interface Editor`, after `ruleLabel`, add:

```ts
  /** A phase trigger's name: the engine's own label, or the boss module's with game names filled in. */
  triggerLabel(when: string): string;
```

In `src/tactics/TacticsPage.ts`, add (beside `ruleLabel`):

```ts
  triggerLabel(when: string): string {
    const own = this.l.triggers[when];
    if (own) return own;
    const trigger = bossOf(this.#book.boss).triggers.find((t) => t.id === when);
    if (!trigger) throw new Error(`boss module "${this.#book.boss}" has no trigger "${when}"`);
    return fillNames(trigger.label[this.locale], this.names);
  }
```

with `import { fillNames } from "../engine/names.ts";`.

- [ ] **Step 2: `main.ts` loads the module's names**

In `src/tactics/main.ts`:
- replace the `texts` import with nothing;
- add `import { creatureName, spellsNamed } from "../engine/names.ts";`;
- replace `import { CAST_SPELLS, castIconKey } from "./castBar.ts";` with `import { castIconKey } from "./castBar.ts";`.

The playbook is needed before the spell ids, so fetch it first:

```ts
  const book = await fetch("/__playbook/marrowgar").then(async (r) => {
    if (!r.ok) throw new Error(`the playbook: ${r.status}`);
    return requireWords((await r.json()) as Playbook);
  });
  const module = bossOf(book.boss);
  // His spells' names and icons (names.ts spellsNamed) and the two the editor still names itself until C2.
  const spellIds = [...new Set([...spellsNamed(module), MARROWGAR.spells.coldflameDamage, MARROWGAR.spells.impale])];
  const [strings, records] = await Promise.all([
    loadGlobalStrings(readBytes),
    fetch(`${gateway}/v1/${locale}/spells?ids=${spellIds.join(",")}`).then(async (r) => {
      if (!r.ok) throw new Error(`gateway answered ${r.status} for spell records`);
      return (await r.json()) as { id: number; name: string; icon: string }[];
    }),
  ]);
```

(This replaces the three-part `Promise.all` and the old `spellIds` line.) Then:
- `name(...)` becomes `const name = (entry: number) => creatureName(module, entry, locale);`.
- `global` becomes an error when GlobalStrings lacks the key:

```ts
  const global = (key: string) => { const text = strings.get(key); if (text === undefined) throw new Error(`GlobalStrings has no ${key}`); return text; };
```

- `names` becomes:

```ts
    names: {
      boss: name(module.units["boss"]!.entry), boneSpike: name(36619),
      boneStorm: spell(MARROWGAR.spells.boneStorm), boneSpikes: spell(MARROWGAR.spells.boneSpikeGraveyard), coldflame: spell(MARROWGAR.spells.coldflameDamage),
      normal: global("RAID_DIFFICULTY1"), heroic: global("RAID_DIFFICULTY3"),
      spells: new Map(spellsNamed(module).map((id) => [id, spell(id)])),
      spell, creature: name,
    },
```

- `icons` becomes:

```ts
    icons: Icons.load(readBytes, {
      ...Object.fromEntries(Object.entries(module.show.icons).map(([key, id]) => [key, record(id).icon])),
      ...Object.fromEntries(module.show.casts.map((id) => [castIconKey(id), record(id).icon])),
    }),
```

Replace `bossOf(book.boss)` elsewhere in the file with `module`.

- [ ] **Step 3: Lists, Inspector, TopBar**

In `src/tactics/Lists.ts`, replace:

```ts
      const trigger = (l.triggers[phase.when] ?? phase.when).replace("{storm}", names.boneStorm).replace("{spike}", names.boneSpike);
```

with:

```ts
      const trigger = e.triggerLabel(phase.when);
```

and remove `names` from that function's destructuring if `tsc` names it unused.

In `src/tactics/Inspector.ts`:

```ts
    if (phase.when === "storm-soon" || phase.when === "pull") field(l.lead, …
```

becomes

```ts
    // A lead (s) for the engine's pull and for every boss trigger that reads one.
    const takesLead = phase.when === "pull" || bossOf(e.book.boss).triggers.some((t) => t.id === phase.when && t.lead !== undefined);
    if (takesLead) field(l.lead, …
```

(keep the rest of that line). The reaction select:

```ts
    field(l.react, select([["", l.reactNone], ["disengage", l.reactDisengage]], place.react ?? "", …
```

becomes

```ts
    const reactions = Object.entries(bossOf(e.book.boss).reactions).map(([id, r]): [string, string] => [id, fillNames(r.label[e.locale], e.names)]);
    field(l.react, select([["", l.reactNone], ...reactions], place.react ?? "", …
```

and the rule's description:

```ts
    what.textContent = (l.ruleKinds[rule.kind] ?? rule.kind).replace("{spike}", e.names.boneSpike);
```

becomes

```ts
    const def = bossOf(e.book.boss).mechanics[rule.kind];
    if (!def) throw new Error(`boss module "${e.book.boss}" has no mechanic rule "${rule.kind}"`);
    what.textContent = fillNames(def.label[e.locale], e.names);
```

Add `import { bossOf } from "../engine/bosses/index.ts";` and `import { fillNames } from "../engine/names.ts";`.

In `src/tactics/TopBar.ts`, `spellName` becomes `e.names.spell` (delete the local helper), and its error message moves into `main.ts`'s `spell` (`no spell record …`).

- [ ] **Step 4: Casts, cast bars, timeline**

In `src/tactics/castBar.ts`:
- delete `CAST_SPELLS`, its comment and the `MARROWGAR` import;
- `castName`'s doc and error become `/** A cast spell's name from the loaded ones (names.ts spellsNamed); one not loaded is an error. */` and `` `spell ${spell} is cast but its name is not loaded (BossModule.show.casts)` ``.

In `src/tactics/casts.ts`:
- delete `SWINGS` and the `MARROWGAR` import;
- give `castsAt` a fourth parameter `swings: readonly number[]` and use `swings.includes(ev.spell)` instead of `SWINGS.has(ev.spell)`;
- update the header: "Bone Slice is left out" becomes "A boss's swings (`BossModule.show.swings`; Marrowgar's Bone Slice) are left out".

Callers:
- `MapCanvas.ts` and `Map3D.ts`: `castsAt(…, (id) => bosses.has(id))` → `castsAt(…, (id) => bosses.has(id), bossOf(recording.boss).show.swings)` (`m.recording` in Map3D); import `bossOf` where missing.
- `FrameVisuals.ts:101`: `castsAt(run.events, run.t, () => true)` → `castsAt(run.events, run.t, () => true, [])`. The precast holds read casts with a cast time only; swings are instants.

In `src/tactics/Timeline.ts`, replace:

```ts
      if (ev.e === "cast" && ev.unit === 0) {
        if (ev.spell === MARROWGAR.spells.boneStorm) { g.fillStyle = "#ff6b6b"; g.fillRect(x(ev.t), row, Math.max(px(2), x(ev.ms)), px(5)); }
        else if (spike) Icons.draw(g, spike, x(ev.t) + px(7), row + rowH / 2, Math.min(rowH, px(16)));
        else { g.fillStyle = "#e8d8a8"; g.fillRect(x(ev.t), row, Math.max(px(2), x(ev.ms)), px(5)); }
      }
```

with:

```ts
      if (ev.e === "cast" && ev.unit === 0) {
        // His casts as the module marks them: a coloured bar over the cast time, or an icon.
        const mark = show.timeline.find((m) => m.spell === ev.spell);
        const sprite = mark?.mark === "icon" ? e.icons?.spell(mark.icon) : undefined;
        if (mark?.mark === "bar") { g.fillStyle = mark.color; g.fillRect(x(ev.t), row, Math.max(px(2), x(ev.ms)), px(5)); }
        else if (sprite) Icons.draw(g, sprite, x(ev.t) + px(7), row + rowH / 2, Math.min(rowH, px(16)));
        else { g.fillStyle = "#e8d8a8"; g.fillRect(x(ev.t), row, Math.max(px(2), x(ev.ms)), px(5)); }
      }
```

with `const show = bossOf(r.boss).show;` before the loop. Delete `const spike = e.icons?.spell("spike");` and the `MARROWGAR` import; import `bossOf`. Update the comment above the row to "his casts (as his module marks them)".

- [ ] **Step 5: The editor's labels lose the module's**

In `src/tactics/labels.ts`, in both locales:
- delete the `triggers` entries `storm-soon`, `storm-cast`, `storm-first`, `storm`, `after-storm`, `spikes` (keep `countdown`, `pull`, `normal`);
- delete `ruleKinds` and `reactDisengage`.

Then fix what `tsc` names: the label types, and `docs/BROWSER-TEXT.md`'s rows for these labels. Move those rows to a line "Marrowgar's trigger, rule and reaction labels: src/engine/bosses/marrowgar/index.ts".

- [ ] **Step 6: The cast test uses the module**

In `tests/tactics-casts.test.ts`:
- replace `castsAt(events, …, boss)` calls by adding `, [69055]` (Bone Slice) as the swings, and `castsAt(r.events, …, (u) => …)` by adding `, bossOf("marrowgar").show.swings`;
- in the last test, replace `const { CAST_SPELLS } = await import("../src/tactics/castBar.ts");` with `const CAST_SPELLS = bossOf("marrowgar").show.casts;`;
- import `bossOf`;
- rename the last test to "every spell a cast bar shows in a run is one of his module's casts (its name and icon are loaded)".

- [ ] **Step 7: Check**

Run: `npx tsc --noEmit -p .`
Expected: no output.

Run: `node tools/golden.ts` → `all 36 runs identical`. Run: `npm test` → all pass (2 skipped).

- [ ] **Step 8: Commit (with the owner's go-ahead)**

```powershell
git add src/tactics tests/tactics-casts.test.ts docs/BROWSER-TEXT.md
git commit -m "Tactics editor: trigger, rule and reaction labels, cast bars and timeline marks from the boss module"
```

---

### Task 3: The training page's names and yells; the fallbacks become errors

**Files:**
- Modify: `src/training/main.ts` (names, spells, start page, two fallbacks)
- Modify: `src/training/Hud.ts:22-35, 296-297`
- Modify: `tools/boss-texts.ts`

- [ ] **Step 1: Yells by the speaking unit's entry**

In `src/training/Hud.ts`:
- delete the `BossText` interface and import it with `import type { BossText } from "../engine/boss.ts";`;
- replace the options' `creature: number;` (and its comment) with:

```ts
  /** A unit's creature entry (its boss module's definition), for its yells; undefined for a player. */
  entryOf(unit: Unit): number | undefined;
```

- replace:

```ts
      const group = this.#options.texts.filter((t) => t.creature === this.#options.creature && t.group === event.text);
```

with:

```ts
      const speaker = world.units[event.unit];
      const entry = speaker && this.#options.entryOf(speaker);
      const group = this.#options.texts.filter((t) => t.creature === entry && t.group === event.text);
```

(`world` is `update`'s parameter there; if the loop sits in a method without it, pass it as `update` does.)

- [ ] **Step 2: `main.ts` takes names from the module**

In `src/training/main.ts`:
- delete the `texts` JSON import and the `creatureName` function;
- add `import { creatureName, spellsNamed } from "../engine/names.ts";` and `import { unitDef } from "../engine/units.ts";`.

In `startPage`:

```ts
  const spellName = (id: number) => records.find((r) => r.id === id)?.name ?? String(id);
```

becomes

```ts
  const spellName = (id: number) => { const r = records.find((each) => each.id === id); if (!r) throw new Error(`no spell record ${id}`); return r.name; };
```

and

```ts
    locale, strings, raidName: world.mapName(module.room.map) ?? String(module.room.map), bossName: creatureName("36612", locale),
```

becomes

```ts
    locale, strings, raidName: requireMapName(world.mapName(module.room.map), module.room.map), bossName: creatureName(module, module.units["boss"]!.entry, locale),
```

with, above `startPage`:

```ts
/** Map.dbc's name for the map; a missing one is an error, never its number. */
function requireMapName(name: string | undefined, map: number): string {
  if (!name) throw new Error(`Map.dbc has no name for map ${map}`);
  return name;
}
```

In the run, the spell list:

```ts
  const spellIds = [...Object.values(DK.kit).map((a) => a.spell), MARROWGAR.spells.boneStorm, MARROWGAR.spells.boneSpikeGraveyard,
    55078, 55095, MARROWGAR.spells.impaled, MARROWGAR.spells.berserk];
```

becomes

```ts
  // The character's kit and its diseases (Blood Plague 55078, Frost Fever 55095), and his spells (names.ts spellsNamed).
  const spellIds = [...new Set([...Object.values(DK.kit).map((a) => a.spell), 55078, 55095, ...spellsNamed(module)])];
```

Delete `const localName = …`. The voice loads `module.texts.yells` instead of `texts.texts`.

The HUD options:

```ts
    locale, spells, iconUrl, strings, texts: texts.texts, creature: 36612,
    nameOf: (unit) => (unit.kind === "boss" ? localName("36612") : unit.kind === "spike" ? localName("36619") : unit.name),
```

become

```ts
    locale, spells, iconUrl, strings, texts: module.texts.yells,
    entryOf: (unit) => unitDef(world, unit)?.entry,
    nameOf: (unit) => { const def = unitDef(world, unit); return def ? creatureName(module, def.entry, locale) : unit.name; },
```

Remove the `MARROWGAR` import if `tsc` names it unused.

- [ ] **Step 3: `tools/boss-texts.ts` writes into the module, never half**

In `tools/boss-texts.ts`:
- change the usage line in the header to `//   node tools/boss-texts.ts <boss id> <creature entry> … > src/engine/bosses/<boss id>/texts.json`, and the old example to `node tools/boss-texts.ts marrowgar 36612 36619`;
- read the boss id as the first argument (only for the message) and the entries from the rest;
- where the deDE cells are read (`german || ""`), make a missing one an error:

```ts
const need = (text: string | undefined, what: string): string => {
  if (!text) { console.error(`no deDE ${what}: the texts would be half (decision 10)`); process.exit(1); }
  return text;
};
```

and use `need(german, \`name of ${entry}\`)` for names and `` need(german, `text ${creature}/${group}/${id}`) `` for yells.

This tool needs the database container, so it is not run here; `npx tsc` checks it.

- [ ] **Step 4: Check**

Run: `npx tsc --noEmit -p .`
Expected: no output.

Run: `Get-ChildItem -Recurse -Include *.ts src/training,src/tactics | Select-String -Pattern 'marrowgar\.texts|"36612"|"36619"|\?\? String\(id\)|\?\? key\b'`
Expected: no output.

Run: `node tools/golden.ts` → `all 36 runs identical`. Run: `npm test` → all pass (2 skipped).

- [ ] **Step 5: Both pages in the browser**

In a tab of your own (preview servers `gateway` and `web` running):
1. **Editor:** `http://localhost:5174/tactics.html?locale=deDE&start=storm&mode=10n&seed=7`.
   - The phase list's hover titles read as before, e.g. "Er wirkt Knochensturm", "Ein Knochenstachel steht".
   - The lead field shows for "Vor dem Knochensturm" and "Pull".
   - The reaction select offers "Rückzug aus dem Ansturm".
   - The far-spike rule's description reads as before.
   - Cast bars and timeline marks are as before: the red bar for Bone Storm, the spike icon.
   - Then `locale=enGB`, the same in English.
2. **Training:** `http://localhost:5174/training.html?locale=deDE` shows the start page with "Lord Mark'gar" and "Eiskronenzitadelle". A run (`&start=storm&mode=10n&seed=7&slot=mt`, advanced with `renderNow`) shows his yell at the pull and his name in the target frame.
3. **Console:** no errors other than the known 404s.

- [ ] **Step 6: Commit (with the owner's go-ahead)**

```powershell
git add src/training tools/boss-texts.ts
git commit -m "Training page: names and yells from the boss module by entry; text fallbacks become errors"
```

---

## After this plan

- **Plan C2 (spec step 7):** the format change. It turns `Frame.patches` and `Frame.charge` into `Frame.marks`, and the summary's Marrowgar fields into `Summary.checks`, with labels from the module. The `Why` kinds "spike" and `fire` become generic, and `GameNames`' Marrowgar fields go. It is proven by projecting the new format back to the legacy one in `tools/golden.ts`, then new golden hashes. It also covers the pages' boss-as-unit-0 and the overlay's and visuals' Coldflame and charge.
- **Plan C3:** `engine/creature.ts` and the grep gate. The training page's `bossOf("marrowgar")` becomes a boss choice.
- **Plan C4:** baking Deathwhisper's room and the stairs test.
