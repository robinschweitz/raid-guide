# Boss Module, Plan C2: The Format Change

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The recording loses its Marrowgar-shaped fields:
- `Frame.patches` and `Frame.charge` become `Frame.marks`, which hold zones and lines;
- the summary's storm, charges, Disengages, stack Coldflame and spikes killed become `Summary.checks`, defined by the boss module;
- the bots' reasons lose `"spike"` and `fire` for a generic rule kind and the zone's spell.

The editor, the training page and `tools/sim.ts` read the new shapes. The 36 reference runs are proven unchanged by translating the new format back to the old, and new reference hashes are stored afterwards (the owner's decision 3).

**Architecture:**
- Spec step 7 ([docs/superpowers/specs/2026-11-21-boss-module-design.md](../specs/2026-11-21-boss-module-design.md) §3 "Units and frame extras", "Starts, room, cap, checks, text"). It builds on C1 (commit bdb0949).
- The module gains `marks(world)` and `checks`:
  - `marks(world)`: Marrowgar's are his Coldflame patches as zones and his storm charge as a line.
  - `checks`: label in Words with placeholders, how the value reads, when it is shown, the problem threshold, the ten-seed aggregation.
- The summary keeps the generic part: `over`, `bossOff`, `deaths`, `stages`, `bossHp`, `engaged`.
- `Why` becomes `{ kind: "rule"; rule; unit }`, and `zone?: spell` instead of `fire?: true`.
- `tools/golden.ts` gets a temporary `legacy()` projection that rebuilds the old shapes key by key (JSON key order matters for the hash). With it, all 36 hashes must stay as stored. Task 4 removes it and writes the new hashes.

**Tech Stack:** TypeScript (strict), `node --test`, `node tools/golden.ts`.

**Commits:** only with the owner's go-ahead (AGENTS.md).

---

## File structure

| File | Change | Responsibility |
| --- | --- | --- |
| `src/engine/boss.ts` | modify | `Mark`, `CheckValue`, `CheckDef`; `BossModule.marks`, `.checks`; `ShowDef.zones`. |
| `src/engine/bosses/marrowgar/index.ts` | modify | His marks and checks. |
| `src/engine/recording.ts` | modify | `Frame.marks`, generic `Summary` + `checks`, `checkValue`. |
| `src/engine/types.ts`, `src/engine/director.ts` | modify | `Why` `rule` / `zone`. |
| `src/engine/names.ts` | modify | Check labels in `moduleWords`, zone spells in `spellsNamed`. |
| `tools/golden.ts` | modify | `legacy()` (Task 1), removed with new hashes (Task 4). |
| `src/tactics/{MapCanvas,Map3D,FrameVisuals,Timeline,Inspector,TacticsPage,Editor,labels,main}.ts` | modify | Marks, checks, reasons. |
| `src/training/{Overlay,Visuals,Hud,main}.ts`, `tools/sim.ts` | modify | Zones, marks, checks; the boss by kind. |
| `tests/engine-recording.test.ts`, `tests/engine-bots.test.ts`, `tests/tactics-3d.test.ts`, `tests/tactics-labels.test.ts`, `tests/engine-conditions.test.ts` | modify | The new shapes. |

---

### Task 1: The new format in the engine, proven through the old one

**Files:**
- Modify: `src/engine/boss.ts`, `src/engine/bosses/marrowgar/index.ts`, `src/engine/recording.ts`, `src/engine/types.ts:55-68`, `src/engine/director.ts:176, 247`, `src/engine/names.ts`, `tools/golden.ts`
- Modify: `tests/engine-recording.test.ts:23, 30`, `tests/engine-bots.test.ts:59`, `tests/tactics-3d.test.ts:9`, `tests/engine-conditions.test.ts` (test module)

- [ ] **Step 1: The types**

In `src/engine/boss.ts`, add after `ShowDef`:

```ts
/** A mark of the moment the views draw: burning ground, or a line (a charge to its target). */
export type Mark =
  | { kind: "zone"; id: number; x: number; y: number; radius: number; spell: number }
  | { kind: "line"; from: Vec; to: Vec; target: number | null };

/** A check's value: a number, none, or a chain of units in order (name and slot). */
export type CheckValue = number | null | readonly { unit: number; name: string; slot: string | null }[];

/** One of the boss's checks of a run (the editor's results, the ten-seed line, tools/sim.ts). */
export interface CheckDef {
  id: string;
  /** Our words, with {spell:…} and {unit:…} for game names. */
  label: Words;
  measure(world: World): CheckValue;
  /** How the value reads: ms after the pull as seconds, a count, or a chain (its first four). */
  show: "seconds" | "count" | "chain";
  /** Shown only at this start, or only in heroic (or only in normal). */
  only?: { start?: string; heroic?: boolean };
  /** A count above this is drawn as a problem. */
  bad?: number;
  /** In the ten-seed line: the sum, or the first link's slot tallied. */
  batch?: "sum" | "first-slot";
}
```

In `ShowDef`, add:

```ts
  /** The spells of his burning ground (the bots' reasons name them; the views draw their areas). */
  zones: readonly number[];
```

In `interface BossModule`, after `pursuits`, add:

```ts
  /** The moment's marks for the views (zones, lines). */
  marks(world: World): Mark[];
  /** His checks of a run, in the order the editor lists them. */
  checks: readonly CheckDef[];
```

In `tests/engine-conditions.test.ts`'s test module, add:
- `marks: () => [],` and `checks: [],`;
- `zones: []` inside its `show`.

- [ ] **Step 2: Marrowgar's marks and checks**

In `src/engine/bosses/marrowgar/index.ts`, extend the imports:

```ts
import type { BossModule, Mark, Zone } from "../../boss.ts";
import type { World } from "../../types.ts";
import { hasAura } from "../../combat.ts";
import { eventsOf } from "../../stream.ts";
```

Above `export const marrowgar`, move the zones into a function, and write the marks and the checks' measures:

```ts
/** His burning ground: the Coldflame patches (69146, 3 yd). */
const zones = (world: World): Zone[] => inWorld(world)
  .filter((u) => u.kind === "coldflame" && u.alive && u.ai["patch"])
  .map((u) => ({ id: u.id, pos: u.pos, facing: u.facing, radius: 3, spell: MARROWGAR.spells.coldflameDamage }));

/** The zones as marks, and Bone Storm's charge under way as a line to where he charges, at whom. */
function marks(world: World): Mark[] {
  const all: Mark[] = zones(world).map((z) => ({ kind: "zone", id: z.id, x: z.pos.x, y: z.pos.y, radius: z.radius, spell: z.spell }));
  const boss = inWorld(world).find((u) => u.kind === "boss");
  if (boss && hasAura(boss, MARROWGAR.spells.boneStorm) && boss.move.kind === "point" && boss.move.speed === 25)
    all.push({ kind: "line", from: { x: boss.pos.x, y: boss.pos.y }, to: { x: boss.move.to.x, y: boss.move.to.y }, target: chargeTarget(boss) });
  return all;
}

/** The fight's zero (his engage), ms of the run. */
const zero = (world: World) => eventsOf(world.events, "combat").find((e) => e.on)?.t ?? 0;
/** The slots that stand together in the stack (owner's decision 8: kept in his check until playbook v3). */
const STACK = new Set(["melee", "ranged", "healers"]);
```

In the module, replace `zones: (world) => inWorld(world)…,` (the whole three-line entry) with `zones,`, add `marks,` after `pursuits`, add `zones: [MARROWGAR.spells.coldflameDamage],` inside `show`, and add after `show`:

```ts
  // The checks the tactics editor's results list (recording.ts summarise had them before plan C2).
  checks: [
    {
      id: "storm", show: "seconds", only: { start: "pull" },
      label: { enGB: "{spell:69076}: cast after the pull", deDE: "{spell:69076}: Wirken nach dem Pull" },
      measure: (world) => {
        const cast = eventsOf(world.events, "cast").find((e) => e.spell === MARROWGAR.spells.boneStorm);
        return cast ? cast.t - zero(world) : null;
      },
    },
    {
      id: "charges", show: "chain", batch: "first-slot",
      label: { enGB: "{spell:69076}: Charges", deDE: "{spell:69076}: Anstürme" },
      measure: (world) => {
        const boss = inWorld(world).find((u) => u.kind === "boss")!;
        return eventsOf(world.events, "move").filter((e) => e.unit === boss.id && e.speed === 25 && e.target !== undefined && e.target !== null)
          .map((e) => ({ unit: e.target!, name: world.units[e.target!]!.name, slot: world.run!.slotOf[e.target!] ?? null }));
      },
    },
    {
      id: "disengages", show: "count", only: { heroic: true },
      label: { enGB: "Disengage used", deDE: "Rückzug benutzt" },
      measure: (world) => eventsOf(world.events, "spell").filter((e) => e.spell === 781).length,
    },
    {
      id: "stackFlame", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:69146}: hits on the stack", deDE: "{spell:69146}: Treffer auf dem Stack" },
      measure: (world) => {
        const stack = new Set(inWorld(world).filter((u) => STACK.has(world.run!.slotOf[u.id] ?? "")).map((u) => u.id));
        return eventsOf(world.events, "damage").filter((e) => e.spell === MARROWGAR.spells.coldflameDamage && stack.has(e.unit)).length;
      },
    },
    {
      id: "spikesKilled", show: "count",
      label: { enGB: "{unit:36619}: killed", deDE: "{unit:36619}: getötet" },
      measure: (world) => eventsOf(world.events, "death").filter((e) => world.units[e.unit]!.kind === "spike").length,
    },
  ],
```

(The measures are `summarise`'s former lines, unchanged; `zero` is its `engaged ?? 0`.)

In `src/engine/names.ts`'s `moduleWords`, add `for (const c of module.checks) all.push({ path: \`checks.${c.id}\`, words: c.label });`. In `spellsNamed`, add `...module.show.zones` to the set.

- [ ] **Step 3: The recording**

In `src/engine/recording.ts`:
- import `bossOf` (from `./bosses/index.ts`) and the types `Mark`, `CheckValue` (from `./boss.ts`);
- drop `MARROWGAR`, `chargeTarget`, `hasAura` and the `STACK` constant if nothing else uses them.

Replace in `Frame`:

```ts
  /** The burning Coldflame patches, by unit id (the 3D view keeps one fire per patch). */
  patches: { id: number; x: number; y: number }[];
  /** Bone Storm's charge under way: where to, and at whom. */
  charge: { x: number; y: number; target: number | null } | null;
```

with:

```ts
  /** What the boss module marks at this moment (BossModule.marks): burning zones, a charge's line. */
  marks: Mark[];
```

Delete `export interface Charge …`. Replace `Summary` with:

```ts
export interface Summary {
  /** How the fight ended within the run: he died, every player did, or not (null). */
  over: "boss" | "raid" | null;
  /** How far he stood from his spot 10 s after the pull (yd). */
  bossOff: number;
  deaths: string[];
  /** The stage changes; null: the fight is over and no stage holds. */
  stages: { stage: string | null; t: number }[];
  bossHp: number;
  /** When he was engaged (ms of the run), the zero of the fight's own clock. */
  engaged: number | null;
  /** The boss module's checks (BossModule.checks), in its order. */
  checks: { id: string; value: CheckValue }[];
}

/** A check's value from a summary (undefined when the boss has no such check). */
export const checkValue = (summary: Summary, id: string): CheckValue | undefined => summary.checks.find((c) => c.id === id)?.value;
```

In `frameOf`, delete the `patches` array and the Coldflame branch: units of kind `coldflame` are still left out of `units`, as their zones are marks. Delete the `charging` line, and return `marks: bossOf(world.boss!).marks(world)` in place of `patches, charge: …`. Keep the loop's `if (u.kind === "coldflame") continue;`.

`summarise` becomes:

```ts
export function summarise(world: World, playbook: Playbook, bossAt: { x: number; y: number } | null): Summary {
  const boss = findBoss(world)!;
  const engaged = eventsOf(world.events, "combat").find((e) => e.on)?.t ?? null;
  const at = bossAt ?? boss.pos;
  return {
    over: fightOver(world),
    bossOff: Math.hypot(at.x - playbook.middle[0], at.y - playbook.middle[1]),
    deaths: eventsOf(world.events, "death").filter((e) => world.units[e.unit]!.kind === "player").map((e) => world.units[e.unit]!.name),
    stages: eventsOf(world.events, "stage").map((e) => ({ stage: e.stage, t: e.t })),
    bossHp: (boss.hp / boss.maxHp) * 100,
    engaged,
    checks: bossOf(world.boss!).checks.map((c) => ({ id: c.id, value: c.measure(world) })),
  };
}
```

- [ ] **Step 4: The reasons**

In `src/engine/types.ts`, replace in `Why`:

```ts
  /** A mechanic rule moved it: into reach of a Bone Spike it cannot hit from its stage spot. */
  | { kind: "spike"; rule: string }
) & { fire?: boolean };
```

with:

```ts
  /** A mechanic rule moved it: into reach of a unit of this kind it cannot hit from its stage spot. */
  | { kind: "rule"; rule: string; unit: string }
) & { zone?: number };
```

and change the comment above `Why`: `` `fire`: Coldflame burns by the spot `` → `` `zone`: burning ground by the spot (its spell) ``.

In `src/engine/director.ts`:
- replace `why.fire = true;` with `why.zone = zone.spell;`;
- replace `why: { kind: "spike", rule: rule.id }` with `why: { kind: "rule", rule: rule.id, unit: def.unit }`;
- remove the two "until the format change (plan C)" sentences from the comments there.

- [ ] **Step 5: The old shape, rebuilt for the hashes**

In `tools/golden.ts`, add above `goldenHashes`:

```ts
import type { Frame, Recording } from "../src/engine/recording.ts";

/**
 * TEMPORARY (plan C2, removed in its Task 4): the recording in its shape before the format change, key
 * by key in the old order, so the stored hashes prove the change kept every run.
 */
function legacy(r: Recording): { frames: unknown[]; summary: unknown } {
  const why = (w: Record<string, unknown>) => {
    const { zone, ...rest } = w as { zone?: number } & Record<string, unknown>;
    const old = rest["kind"] === "rule" ? { kind: "spike", rule: rest["rule"] } : rest;
    return zone !== undefined ? { ...old, fire: true } : old;
  };
  const frames = r.frames.map((f: Frame) => {
    const orders: Record<number, unknown> = {};
    for (const [id, o] of Object.entries(f.orders)) orders[Number(id)] = o ? { x: o.x, y: o.y, leash: o.leash, mode: o.mode, why: why(o.why as unknown as Record<string, unknown>) } : null;
    const patches = f.marks.flatMap((m) => (m.kind === "zone" ? [{ id: m.id, x: m.x, y: m.y }] : []));
    const line = f.marks.find((m) => m.kind === "line");
    return { t: f.t, stage: f.stage, bossFrame: f.bossFrame, units: f.units, orders, patches, charge: line && line.kind === "line" ? { x: line.to.x, y: line.to.y, target: line.target } : null };
  });
  const s = r.summary;
  const check = (id: string) => s.checks.find((c) => c.id === id)!.value;
  const summary = {
    over: s.over, storm: check("storm"), charges: check("charges"), disengages: check("disengages"), bossOff: s.bossOff,
    stackFlame: check("stackFlame"), deaths: s.deaths, spikesKilled: check("spikesKilled"), stages: s.stages, bossHp: s.bossHp, engaged: s.engaged,
  };
  return { frames, summary };
}
```

and in `goldenHashes`, hash the legacy shapes:

```ts
        const old = legacy(r);
        hashes[`${difficulty} ${start} ${seed}`] = createHash("sha1")
          .update(JSON.stringify(r.events)).update(JSON.stringify(old.frames)).update(JSON.stringify(old.summary))
          .digest("hex").slice(0, 12);
```

(The old `Frame` held `orders` as `{ x, y, leash, mode, why }` and `why` with `fire` appended after its own keys; old charges were `{ unit, name, slot }`, the same keys the check now gives.)

- [ ] **Step 6: The tests' shapes**

- `tests/engine-recording.test.ts`: `a.summary.charges[0]?.slot` → `(checkValue(a.summary, "charges") as { slot: string | null }[])[0]?.slot`, and the same for `r.summary.charges` (import `checkValue`).
- `tests/engine-bots.test.ts:59`: `o?.why.kind === "spike"` → `o?.why.kind === "rule"`.
- `tests/tactics-3d.test.ts:9`: `patches: [], charge: null` → `marks: []`.

- [ ] **Step 7: Check the engine (the pages still break)**

Run: `npx tsc --noEmit -p . 2>&1 | Select-String -NotMatch 'src/(tactics|training)/|tools/sim.ts'`
Expected: no output (the remaining errors are in the pages and `tools/sim.ts`, Tasks 2 and 3).

Run: `node tools/golden.ts`
Expected: `all 36 runs identical`. This is the proof. If a run differs, compare one run's old and new JSON (a scratch script printing `legacy(r)` against the commit's `simulate` output) and fix the projection or the measure that differs. Never write hashes here.

Run: `node --test tests/engine-recording.test.ts tests/engine-bots.test.ts tests/engine-boss-modules.test.ts tests/engine-names.test.ts tests/engine-golden.test.ts`
Expected: PASS.

---

### Task 2: The tactics editor reads marks, checks and reasons

**Files:**
- Modify: `src/tactics/MapCanvas.ts:263, 280-285`, `src/tactics/Map3D.ts:112, 125, 133-134`, `src/tactics/FrameVisuals.ts`
- Modify: `src/tactics/Timeline.ts` (casts by the boss's id; charges from the line marks)
- Modify: `src/tactics/Inspector.ts:275, 280-301`, `src/tactics/TacticsPage.ts:255-265, 292, 396`
- Modify: `src/tactics/labels.ts` (checks' and reasons' labels), `src/tactics/Editor.ts` (`GameNames`), `src/tactics/main.ts`
- Modify: `tests/tactics-labels.test.ts:16`

- [ ] **Step 1: The maps draw marks**

In `src/tactics/MapCanvas.ts`, replace:

```ts
    for (const patch of frame.patches) ring(patch, 3 * s, "rgba(120, 200, 255, 0.85)", "rgba(80, 160, 255, 0.25)");
```

with:

```ts
    for (const m of frame.marks) if (m.kind === "zone") ring(m, m.radius * s, "rgba(120, 200, 255, 0.85)", "rgba(80, 160, 255, 0.25)");
```

and the charge block (`const boss = frame.units[0]; if (frame.charge && boss) { const a = this.toScreen(boss), b = this.toScreen(frame.charge); …`) with a loop over line marks:

```ts
    for (const m of frame.marks) {
      if (m.kind !== "line") continue;
      const a = this.toScreen(m.from), b = this.toScreen(m.to);
```

keeping the block's drawing lines unchanged, and closing the loop where the old `if` closed. If `boss` was used after the block, define it there as `frame.units.find((u) => u.kind === "boss")`.

In `src/tactics/Map3D.ts`:
- replace `moment.frame?.patches ?? []` with `moment.frame?.marks ?? []`;
- replace the patches' ring line with `for (const m of frame.marks) if (m.kind === "zone") marks.push({ kind: "ring", x: m.x, y: m.y, z: probe, radius: m.radius, color: [0.47, 0.78, 1, 0.9], fill: [0.31, 0.63, 1, 0.22] });`;
- replace the charge line (`const boss = frame.units[0]; if (frame.charge && boss) marks.push({ kind: "line", from: { x: boss.x, y: boss.y }, to: { x: frame.charge.x, y: frame.charge.y }, …`) with `for (const m of frame.marks) if (m.kind === "line") marks.push({ kind: "line", from: m.from, to: m.to, …` (same `z`, `color`, `width`, `dash`).

In `src/tactics/FrameVisuals.ts`:
- drop the `MARROWGAR` import;
- `#patches: Frame["patches"]` becomes `#zones: Extract<Mark, { kind: "zone" }>[]`;
- `show(units, patches: Frame["patches"], run?)` becomes `show(units, marks: readonly Mark[], run?)` with `this.#zones = marks.filter((m): m is Extract<Mark, { kind: "zone" }> => m.kind === "zone");`;
- `areas` maps `this.#zones` with `spellId: z.spell`;
- `want` adds every zone's spell (`for (const z of this.#zones) spells.add(z.spell);`, replacing `if (patches.length) spells.add(…coldflameDamage)`).

Update the file's header: "the Coldflame patches' ground effects" → "the boss's zones' ground effects (their spells' area kits)". Map3D's `deactivate` passes `[]` as before.

- [ ] **Step 2: The timeline**

In `src/tactics/Timeline.ts`:
- before the events loop, add `const bossId = r.frames[0]?.units.find((u) => u.kind === "boss")?.id;`;
- in the cast branch, replace `ev.unit === 0` with `ev.unit === bossId`;
- replace the charge tick line (`if (ev.e === "move" && ev.unit === 0 && ev.speed === 25) { … }`) with nothing;
- after the events loop, draw a tick where a line mark begins:

```ts
    // A charge's line beginning in a frame (BossModule.marks): a red tick.
    let line: string | null = null;
    for (const f of r.frames) {
      const m = f.marks.find((each) => each.kind === "line");
      const key = m && m.kind === "line" ? `${m.to.x},${m.to.y}` : null;
      if (key && key !== line) { g.fillStyle = "#ff3b3b"; g.fillRect(x(f.t) - px(1), row + px(7), px(2), rowH - px(7)); }
      line = key;
    }
```

- [ ] **Step 3: The results list from the module's checks**

In `src/tactics/Inspector.ts`'s `renderChecks`, replace the lines from `const slot = …` through `row(\`${n.boneSpike}: ${l.killed}\`, …);` with:

```ts
    const slot = (id: string | null) => (id ? e.slotLabel(id) : "?");
    const heroic = e.difficulty.endsWith("h");
    for (const check of bossOf(e.book.boss).checks) {
      if (check.only?.start !== undefined && check.only.start !== e.start) continue;
      if (check.only?.heroic !== undefined && check.only.heroic !== heroic) continue;
      const value = checkValue(s, check.id) ?? null;
      const text = value === null ? l.none
        : typeof value === "number" ? (check.show === "seconds" ? `${e.num(value / 1000, 1, true)} s` : String(value))
        : value.length ? value.slice(0, 4).map((c) => `${c.name} (${slot(c.slot)})`).join(" → ") : l.none;
      row(fillNames(check.label[e.locale], e.names), text, typeof value === "number" && check.bad !== undefined && value > check.bad);
    }
    if (e.start === "pull") row(l.bossOff, `${e.num(s.bossOff, 1, true)} ${l.yd}`, s.bossOff > 12);
    row(l.deaths, s.deaths.length ? s.deaths.join(", ") : l.none, s.deaths.length > 0);
```

with `import { checkValue } from "../engine/recording.ts";`. Remove `n = e.names` from the destructuring if unused.

The reasons line (line 275), `whyText(e.l, order.why, { coldflame: …, spike: …, rule: … })`, becomes:

```ts
whyText(e.l, order.why, { rule: (id) => e.ruleLabel(id), unit: (kind) => e.names.creature(bossOf(e.book.boss).units[kind]!.entry), spell: (id) => e.names.spell(id) })
```

(keep the rest of the line).

- [ ] **Step 4: The ten-seed line from the checks**

In `src/tactics/TacticsPage.ts`'s `runBatch`, replace the three lines from `const firsts = new Map…` through the `this.#batch = …` assignment with:

```ts
        const parts: string[] = [];
        for (const check of bossOf(this.#book.boss).checks) {
          const label = fillNames(check.label[this.locale], this.names);
          if (check.batch === "first-slot") {
            const firsts = new Map<string, number>();
            for (const r of results) {
              const chain = checkValue(r, check.id);
              const first = Array.isArray(chain) ? chain[0] : undefined;
              const key = first ? this.slotLabel(first.slot ?? "?") : l.none;
              firsts.set(key, (firsts.get(key) ?? 0) + 1);
            }
            parts.push(`${label}, ${l.first}: ${[...firsts].map(([k, v]) => `${k} ${v}×`).join(", ")}`);
          } else if (check.batch === "sum") {
            parts.push(`${label} ${results.reduce((a, r) => a + Number(checkValue(r, check.id) ?? 0), 0)}`);
          }
        }
        const deaths = results.reduce((a, r) => a + r.deaths.length, 0);
        this.#batch = `${l.batchResult}: ${[...parts, `${l.deaths} ${deaths}`].join(" · ")}`;
```

with `checkValue` imported from `../engine/recording.ts`. In `handle(...)` (line 292) and the other spot at line 396, `frame?.units[0]` becomes `frame?.units.find((u) => u.kind === "boss")`.

- [ ] **Step 5: Labels and names**

In `src/tactics/labels.ts`, in both locales:
- delete `stormAt`, `charges`, `disengages`, `stackFlame`, `killed`, `firstCharge`;
- add `first: "first"` / `first: "erster"`;
- rename `whySpike` to `whyRule` with `{unit}` in place of `{spike}`;
- rename `whyFire` to `whyZone` with `{zone}` in place of `{coldflame}`.

In `whyText`, the names become `{ rule(id: string): string; unit(kind: string): string; spell(id: number): string }`; the rule branch is `why.kind === "rule" ? fill(l.whyRule, { unit: names.unit(why.unit), rule: names.rule(why.rule) })`; the last line is `return why.zone !== undefined ? \`${text}, ${fill(l.whyZone, { zone: names.spell(why.zone) })}\` : text;`.

In `src/tactics/Editor.ts`, delete `boneStorm`, `boneSpikes`, `coldflame`, `boneSpike` from `GameNames`. In `src/tactics/main.ts`:
- delete those four names from `names`;
- delete `MARROWGAR.spells.coldflameDamage` from `spellIds` (it is in `show.zones` now);
- delete the `MARROWGAR` import.

In `tests/tactics-labels.test.ts:16`, the case becomes `whyText(deDE, { kind: "rule", rule: "far-spikes", unit: "spike" }, DE)` with `DE` giving `unit: () => "Knochenstachel"` and `spell: () => "Eisflamme"` in place of `spike` / `coldflame`; the expected text stays.

Update `docs/BROWSER-TEXT.md`: move the five checks' labels to the Marrowgar row ("his checks: …").

- [ ] **Step 6: Check**

Run: `npx tsc --noEmit -p . 2>&1 | Select-String -NotMatch 'src/training/|tools/sim.ts'`
Expected: no output.

Run: `node tools/golden.ts` → `all 36 runs identical`. Run: `node --test tests/tactics-*.test.ts` → PASS.

---

### Task 3: The training page and `tools/sim.ts`

**Files:**
- Modify: `src/training/Overlay.ts`, `src/training/Visuals.ts`, `src/training/Hud.ts:185`, `src/training/main.ts` (pass the module)
- Modify: `tools/sim.ts:25-56`

- [ ] **Step 1: The overlay and the visuals from the module**

`src/training/Overlay.ts`:
- takes the module (`constructor(view, world, probe, module: BossModule)`, stored as `#module`);
- the Coldflame loop becomes `for (const z of this.#module.zones(this.#world)) marks.push({ kind: "ring", x: z.pos.x, y: z.pos.y, z: this.#probe, radius: z.radius, color: …, fill: … });`;
- the charge block becomes `for (const m of this.#module.marks(this.#world)) if (m.kind === "line") marks.push({ kind: "line", from: m.from, to: m.to, z: this.#probe, color: [1, 0.24, 0.24, 0.9], width: 0.5, dash: [2, 1.2] });`;
- the header comment: "the Coldflame patches (3 yd) … Bone Storm's charge line" → "the boss's zones, the bots' planned spots, and the boss module's lines (Marrowgar's charge)".

`src/training/Visuals.ts`:
- takes the module (a constructor parameter after `world`) and drops `MARROWGAR`;
- `areas` becomes `this.#module.zones(world).map((z) => ({ guid: AREA_BASE + BigInt(z.id), spellId: z.spell, position: { x: z.pos.x, y: z.pos.y, z: this.#ground(z.pos.x, z.pos.y), facing: z.facing } }))`;
- the header: "the Coldflame patches and Death and Decay are its ground effects" → "the boss's zones and Death and Decay are its ground effects".

`src/training/Hud.ts:185`: `world.units[0]!` → `world.units.find((u) => u.kind === "boss")!`.

`src/training/main.ts`: pass `module` to `new Visuals(world, module, …)` and `new Overlay(view, world, module.room.probe, module)`.

- [ ] **Step 2: `tools/sim.ts` prints the checks**

Replace its `Summary` interface, `summarise` and the batch's per-check lines:

```ts
interface Run { seed: number; ms: number; checks: { id: string; value: CheckValue }[]; bossOff: number; deaths: string[]; stages: string[]; bossHp: number }

// The checks are the boss module's (BossModule.checks), printed in this tool's own short form.
function summarise(seed: number): Run {
  const t0 = performance.now();
  const { summary: s } = simulate({ playbook, seed, start, difficulty, seconds, every: 500 });
  const ms = performance.now() - t0;
  const zero = s.engaged ?? 0;
  return { seed, ms, checks: s.checks, bossOff: s.bossOff, deaths: s.deaths, stages: s.stages.map((e) => `${e.stage}@${((e.t - zero) / 1000).toFixed(1)}`), bossHp: s.bossHp };
}

/** A check's value in short: a number, "-", or the chain's first four as name(slot). */
const short = (v: CheckValue | undefined): string =>
  v === undefined || v === null ? "-" : typeof v === "number" ? String(v) : v.slice(0, 4).map((c) => `${c.name}(${c.slot ?? "?"})`).join(" ");
```

In the batch branch:
- replace the storm, charge, Disengage, Coldflame and spikes lines with one line per module check: `for (const check of bossOf(playbook.boss).checks) console.log(\`${check.id}: ${results.map((r) => short(r.checks.find((c) => c.id === check.id)?.value)).join(" | ")}\`);`;
- keep the wall time, `boss off`, deaths and boss health lines;
- the single-run branch prints `JSON.stringify` of its `Run` as before.

Import `bossOf` and the `CheckValue` type. Update the header to name the checks as the module's.

- [ ] **Step 3: Check**

Run: `npx tsc --noEmit -p .`
Expected: no output.

Run: `Get-ChildItem -Recurse -Include *.ts src/tactics,src/training,tools | Select-String -Pattern 'bosses/marrowgar/script|units\[0\]|\.patches\b|frame\.charge'`
Expected: no output.

Run: `node tools/golden.ts` → `all 36 runs identical`. Run: `npm test` → all pass (2 skipped). Run: `node tools/sim.ts --batch 3 --start storm` → three runs' checks printed.

---

### Task 4: New reference hashes; the pages in the browser

**Files:**
- Modify: `tools/golden.ts` (the projection goes)
- Modify: `tests/golden/marrowgar.json` (rewritten)

- [ ] **Step 1: Hash the new format**

In `tools/golden.ts`:
- delete `legacy()` with its comment, and its `Frame` / `Recording` import;
- restore the hash to `r.frames` and `r.summary`.

Run: `node tools/golden.ts`
Expected: `changed: …` (all 36: the shapes changed, the fight did not; Task 1 proved that).

Run: `node tools/golden.ts --write` → `wrote 36 hashes to tests/golden/marrowgar.json`. Run: `node tools/golden.ts` → `all 36 runs identical`. Run: `npm test` → all pass (2 skipped).

- [ ] **Step 2: Both pages in the browser**

In a tab of your own:
1. **Editor:** `http://localhost:5174/tactics.html?locale=deDE&start=pull&mode=10n&seed=7`.
   - **2D at a storm moment:** the Coldflame rings and the red dashed charge line.
   - **3D:** the same as ground marks; the Coldflame fire stands.
   - **Timeline:** the red charge ticks and Bone Storm's red cast bars.
   - **"Ergebnis" tab:** the rows read as before ("Knochensturm: Wirken nach dem Pull", "Knochensturm: Anstürme", "Eisflamme: Treffer auf dem Stack", "Knochenstachel: getötet", plus the boss distance, deaths and health).
   - **Ten seeds:** the line lists the first charge's slots, the stack's Coldflame hits and the deaths.
   - **A far-spike moment** (10N storm start seed 42, 85.9 s): the reason reads as before.
   - **`locale=enGB`:** the results in English.
2. **Training** (`start=storm…&slot=mt`, `renderNow`): the Coldflame rings, the charge line and the fire.
3. **Console:** no errors other than the known 404s.

- [ ] **Step 3: Commit (with the owner's go-ahead)**

```powershell
git add -A src tools tests docs
git commit -m "Format change: Frame.marks, Summary.checks, generic reasons; proven through the old shape, new reference hashes"
```

---

## After this plan

- **Plan C3:** `engine/creature.ts` from Marrowgar's script (victim, chase, swing, cast/finish), and the gate: no "marrowgar|spike|coldflame|storm" in `src` outside `bosses/marrowgar/` and tests. The editor's spike drawing and selection circle become the module's `show`, and the training page's `bossOf("marrowgar")` becomes a boss choice.
- **Plan C4:** baking Deathwhisper's room and the stairs test.
