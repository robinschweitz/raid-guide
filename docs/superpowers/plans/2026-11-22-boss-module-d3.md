# Boss module plan D3: her mana in the pages, the kill order in the editor

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two things become visible that the engine has had since D1/D2:
- Lady Deathwhisper's mana, her Mana Barrier, shows as a blue bar in the training HUD (boss frame and target frame) and on the editor's 2D map.
- The kill order (`Playbook.targets`, decision 5) is listed and edited in the tactics editor, as the rules are.

Phase 2's spells stay spec step 10 (plan D4).

**Architecture:**
- **HUD.** `Hud.ts` gets a `.mana` bar in its boss and target frames, shown only for a unit with `power`. The colour is the client's mana colour: PowerBarColor["MANA"] = (0, 0, 1) in FrameXML `UnitFrame.lua`.
- **Editor map.** `MapCanvas` draws the boss's health and, when the frame carries it, his power, as two thin bars under his mark.
- **Kill order in the editor.** `Lists` gets a "Kill order" section with one row per entry:
  - the playbook's own entries;
  - or, when the playbook has none, the module's default, badged "default".
  - A row is selected like a rule. `Inspector` shows its slots as checkboxes and Earlier/Later buttons.
  - The first edit of a default copies it into the playbook: roles become the slots that take those roles (`editing.ts` `defaultTargets`).
  - Selecting a stage, slot or rule clears the selection.
- **Labels.** New labels go into `labels.ts` (enGB, deDE) and `docs/BROWSER-TEXT.md`. Two enGB labels said "his" for any boss ("Boss off his spot …"). They now say "the boss's". German "der Boss … seinem" is right for any boss.

**Tech Stack:** TypeScript, DOM, node:test.

---

### Task 1: `defaultTargets` (editing.ts)

**Files:** Modify `src/tactics/editing.ts`. Test `tests/tactics-editing.test.ts` (create it if missing, else append).

- [ ] **Step 1: Test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { defaultTargets } from "../src/tactics/editing.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { bossOf } from "../src/engine/bosses/index.ts";

test("the module's default kill order, by role, as the slots that take those roles", () => {
  const book = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  assert.deepEqual(defaultTargets(book, bossOf("marrowgar")), [{ unit: "spike", slots: ["bait1", "bait2", "melee", "ranged", "healers", "hunters"] }]);
});
```

- [ ] **Step 2: Code** (append to `editing.ts`; import `BossModule` and `TargetOrder` types)

```ts
/**
 * The boss module's default kill order (BossModule.targets, by role) as a playbook's (by slot): each
 * entry's slots are those whose `who.role` is one of its roles, in the playbook's slot order.
 */
export function defaultTargets(book: Playbook, module: BossModule): TargetOrder[] {
  return module.targets.map((rule) => ({
    unit: rule.unit,
    slots: book.slots.filter((s) => s.who.role !== undefined && (rule.roles as readonly string[]).includes(s.who.role)).map((s) => s.id),
  }));
}
```

- [ ] **Step 3:** `node --test tests/tactics-editing.test.ts` passes.

### Task 2: Labels

**Files:** Modify `src/tactics/labels.ts`, `docs/BROWSER-TEXT.md`.

- [ ] Add to enGB, after `ruleDifficulty`:
  - `targets: "Kill order (before the boss)"`
  - `targetDefault: "default"`
  - `targetHint: "Who hits units of this kind before the boss: the first entry with one in reach, the nearest of them. Changing the boss's default makes it this playbook's own."`
  - `targetSlots: "Who"`
  - `earlier: "Earlier"`
  - `later: "Later"`

  Add to deDE:
  - `targets: "Tötungsreihenfolge (vor dem Boss)"`
  - `targetDefault: "Standard"`
  - `targetHint: "Wer Einheiten dieser Art vor dem Boss angreift: der erste Eintrag mit einer in Reichweite, die nächste davon. Wer den Standard des Bosses ändert, macht ihn zum eigenen dieses Playbooks."`
  - `targetSlots: "Wer"`
  - `earlier: "Früher"`
  - `later: "Später"`
- [ ] enGB `bossOff` becomes `"Boss off the boss's spot 10 s after the pull"`. Simpler: `"Boss off the spot 10 s after the pull"`. The mode `pull` becomes `"Just outside the boss's aggro range"`. Check `labels.ts` for other "his" in enGB labels the editor shows for any boss, and make them neutral the same way.
- [ ] `docs/BROWSER-TEXT.md`, in the `src/tactics/labels.ts` row: add the kill order's labels. Add a row for `src/engine/bosses/deathwhisper/index.ts` (her triggers, checks and rules in both locales). Add to the HUD row: the mana bar has no text of its own (its percentage is a number).

### Task 3: The kill order in the editor

**Files:** Modify `src/tactics/Editor.ts`, `src/tactics/TacticsPage.ts`, `src/tactics/Lists.ts`, `src/tactics/Inspector.ts`.

- [ ] **`Editor`:**
  - add `readonly target: number | null;` (the selected entry of the kill order);
  - add `selectTarget(index: number): void;`;
  - add `targets(): { unit: string; slots: string[]; isDefault: boolean }[];` (the playbook's own, or the module's default as slots);
  - add `ownTargets(): import("../engine/playbook.ts").TargetOrder[];` (the playbook's list, made from the default on first use; only inside `edit`).
- [ ] **`TacticsPage`:**
  - `#target: number | null = null`;
  - `selectTarget(i)` sets it and clears `#rule`;
  - `selectStage`, `selectSlot` and `selectRule` set `#target = null`;
  - `targets()` returns `this.#book.targets ?? defaultTargets(this.#book, bossOf(this.#book.boss))`, with `isDefault` set when the playbook has none;
  - `ownTargets()` does `this.#book.targets ??= defaultTargets(…)` and returns it.
- [ ] **`Lists`:**
  - add a fourth section `<h3 class="h-targets"></h3><ul class="targets"></ul>` with heading `l.targets`;
  - `#renderTargets()` makes one `#row` per entry:
    - the colour `#b0a0d0`;
    - the unit kind's icon (`e.icons?.spell(kind)`);
    - the name `e.names.creature(module.units[kind].entry)` followed by `(slot labels)`;
    - the badge `l.targetDefault` when `isDefault`;
  - `selected` when `index === e.target`; a click calls `e.selectTarget(index)`;
  - `render()` calls it.
- [ ] **`Inspector`:**
  - in `#renderOrder`, `if (e.target !== null) { this.#renderTarget(box); return; }` comes before the rule check;
  - `#renderTarget` shows:
    - a head with the creature's name;
    - `l.targetHint`;
    - slot checkboxes under `l.targetSlots` (as `#renderRule`'s, writing `e.ownTargets()[e.target].slots`);
    - two buttons, `l.earlier` and `l.later`, that swap the entry with its neighbour inside `e.edit` (disabled at the ends) and then call `e.selectTarget(newIndex)`.
- [ ] `npm run typecheck`. Then in the browser, editor for both bosses:
  - Marrowgar shows one default row (Bone Spike) that turns into the playbook's own on the first change;
  - Lady Deathwhisper shows her six playbook rows;
  - a change re-simulates and Undo restores.

### Task 4: Her mana in the HUD and on the map

**Files:** Modify `src/training/Hud.ts`, `src/tactics/MapCanvas.ts`.

- [ ] **`Hud.ts`:**
  - CSS: `#hud .mana > i { background: linear-gradient(#3050ff, #0010c0); }`, with a comment citing PowerBarColor["MANA"] (0, 0, 1) in FrameXML UnitFrame.lua.
  - In both the boss frame's and the target frame's HTML, after the `.enemy` bar, add `<div class="bar mana" style="height:8px"><i></i><span></span></div>`.
  - In the update, for each of the two frames: `mana.style.display = unit.power === undefined ? "none" : ""`, and when shown `bar(frame, ".mana", unit.power, unit.maxPower ?? unit.power, `${pct} %`)`.
- [ ] **`MapCanvas.ts`**, in the boss branch after the skull: a health bar and, when `u.power !== undefined`, a mana bar (`#3050ff`). They are thin bars under his mark, sized like the other creatures' health bar: `px(26)` wide, `px(4)` high, at `p.y + px(16)` and `p.y + px(21)`.
- [ ] `npm run typecheck`. Then in the browser:
  - the training page for her shows the blue bar under her health, falling while the bots hit her and gone (empty) after the break;
  - Marrowgar's HUD shows no mana bar;
  - the editor's 2D map shows her two bars.

### Task 5: Check and record

- [ ] `npm test`, `node tools/golden.ts` (identical), the gate test.
- [ ] Browser: both bosses in both locales, no errors.
- [ ] `docs/NIGHT-REPORT.md` entry. Ask the owner to commit.
