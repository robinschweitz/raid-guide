# The combo trainer: next-button hint, attempt review, dummy practice (design)

Owner, 7 Dec 2026 (all three parts approved): a combo trainer, so that the owner can train the proper rotation and learn to
play each class. (1) While the human plays, the action-bar button the class's rotation would press now lights up, from the
same rotation the bots use, with one line saying why. (2) After an attempt, a review: how often the human pressed the
recommended button, idle GCD time, missed procs, lapsed debuffs, HoTs and shields, and the human's output against the bot
playing the same slot on the same seed. (3) Practice on a training dummy, a room without boss mechanics. Per-class lessons
come later; this design leaves hooks for them and keeps them out.

Design questions go to Fable (memory: questions to Fable); the owner is not interrupted. Our own choices are marked "ours",
models and guesses [I]. File references are to this repository on branch training-engine, read 7 Dec 2026.

**As reviewed: Fable approved this spec on 7 Dec 2026 after six corrections.** They are folded into the text and marked
[Fable, 7 Dec 2026]; her answers stand in place of the open questions at the end. T1 runs after the channel-guard stage and
the remaining hunter tasks (S8a2 Tasks 14–18) have merged, since all three edit casters.ts, runner.ts and stream.ts; its plan
(docs/superpowers/plans/2026-12-07-combo-trainer-t1.md) starts by re-checking every cited line against the merged code.

## What exists today (the evidence)

**The bots' choice is already a pure function.** `decide()` (src/engine/rotation.ts l.301–327) walks the resolved rotation
over caster views and returns `{ entry, intent, above }`; its own comment says "pure: no world, no random numbers".
`evaluate()` (l.365–408) reads only the view. The view (src/engine/spells/view.ts `casterView`) "changes nothing in the world";
its castability is `canCast` → `planCast` (src/engine/spells/castable.ts l.158, l.325), which reads state and compares times.
`healTarget`, `shieldTarget`, `cureTarget`, `poolHealth`, `groupHealth` (src/engine/healTarget.ts) only read. `readingAuras`
(spells/mods.ts l.113) sets a module cache and restores it. No random draw is on this path: the run's random numbers are per
unit (rng.ts `unitRng`, l.56–65) and are drawn by the cast, the hit and the boss, never by the decision.

**The side effects sit in one place.** casters.ts `decideFor` (l.82–151) builds the views, calls `decide`, and then `note()`
(l.154–159) writes `unit.ai.lastDecision` and emits the `decision` event. The aim it reads (`unit.ai.aim`) is written by
bots.ts for bots only (`setAim`, l.427–610; `if (bot.ai.controlled) continue`, l.447).

**The human casts through the same runner, with no rotation.** scenario.ts l.142–154 enables the controlled unit as a caster
"with its kit and no rotation (casters.ts casterDecider decides nothing without one)". The runner still asks its decider every
step (runner.ts l.1036–1048; `decideFor` returns null without `unit.ai.rotation`). So **the human's rotation must never go
into `unit.ai.rotation`**: the runner would cast it for him.

**The human's presses.** training/main.ts `beforeStep` (l.240–263) applies the step's inputs through training/inputs.ts
`applyInputs` → clientInput.ts `clientPress` (Wow.exe's own handling) → the runner's client requests → spellQueue.ts
`handleCastRequest` / `processSpellQueue` (AzerothCore's 400 ms spell queue). Both call the runner's `begin` (runner.ts
l.1061–1066), which starts the cast. A refused press shows on the error line; the server's refusal is a `castFailed` event.
The inputs are not written to the stream, nor is the human's movement (`me.pos` is set from the Mover, l.248).

**The bar.** actionBar.ts `ACTION_BARS` has bars for deathknight:tank, druid:healer, paladin:tank, priest:healer. Every
rotation spell of those four specs is on its bar (checked against server/rotations/*.json and the four lists; the paladin's
judgement entry is Judgement of Wisdom on key 8, Light and Justice on the clicked row). `buttonStates` already reads the
same `casterView` the bots decide over. The Fire Mage is in HUMAN_SPECS without a bar (`barOf` throws; the start page shows
him "soon").

**Conditions already have words.** tactics/rotationWords.ts `condText`, `holdText`, `traceText`, `entryTargetText` word
every condition, hold and refusal from tactics/labels.ts `LABELS[locale].rotation` (enGB and deDE), with spell names passed
in from Spell.dbc. The HUD loads its spell names through actionBar.ts `hudSpells` (bar, auras, boss spells).

**The stream** (engine/stream.ts) has `decision` events for bots, `cast`, `spell`, `aura` (with `source`), `damage`,
`heal` (with `overheal`), `castFailed`. The golden runs (tools/golden.ts, tests/golden/marrowgar.json) have no controlled
unit: anything emitted only for a controlled unit leaves every golden hash as it is.

**The training dummy** (engine/bosses/dummy, playbook server/playbooks/dummy.json, deDE "Heroische Trainingsattrappe",
creature_template_locale 31146). It is AzerothCore's `npc_training_dummy`: it never attacks, casts or moves, and its health
never moves (`keepsHealth`, npcs_special.cpp l.319–321). The lab's raid is three: Almaamanar (mage), Valdris (DK, slot mt),
Durgur (paladin, slot ot). It is offered on the start page with the same fixed character list as every boss. Measured with
`node tools/sim.ts --dps --playbook server/playbooks/dummy.json --seconds 120 --seeds 1` (7 Dec 2026): Valdris casts no Rune
Strike (it needs a dodge or parry: the dummy never swings) and Durgur no Hammer of Wrath (target health below 20 %: never).

**Headless speed.** The same tool over Marrowgar, 150 s, the full raid: 9 s wall time in Node, start-up included. A bot run of
an attempt's length is a few seconds of work.

## Approaches for the hint's evaluation

The hard question: evaluate the class's rotation for the human's unit without any effect on the run, so that a human run stays
seed plus inputs and the golden runs stay identical.

**A. One decision core, shared by the bots and an advisor (chosen).** Split casters.ts `decideFor` in two: a pure
`rotationDecision(world, unit, rotation, aim, at, mode)` that builds the views and calls `decide` (what `decideFor` does up
to l.149), and `decideFor`, which calls it and then `note()`. The advisor calls the same core for the human with his own
aim and his own copy of the rotation, never writes `unit.ai.rotation`, never calls `note()`. One truth: the bot and the hint
are the same code over the same data.
- For: exact by construction (a test can compare the advisor with the bot at every bot decision); cheap (lazy views, one
  unit); no RNG on the path; no new rule set.
- Against: the bots decide only when free (at the GCD's or a cast's end); a hint is wanted during the GCD too. That needs a
  "next" reading (below), which is an approximation until the GCD ends.

**B. A shadow world.** Each step, clone the world, turn the human's unit into a bot in the clone, step it once and read its
`decision` event. Free of side effects by construction and exact in timing, but a structured clone of the whole world every
50 ms (units, auras, states, timers) in a page that also renders; the clone also runs the boss and every other bot. Rejected
for cost, and because it answers "what happens next" rather than "what to press now".

**C. The runner asks the human's decider in "advise only" mode.** Put the rotation on the human, let `casterDecider` decide
and return null. Reuses `note()`, so the human gets `decision` events like a bot. But during the GCD every GCD spell is
refused, so it says nothing until the GCD ends; it writes `unit.ai.lastDecision`; and human `decision` events would mix into
the tools that read bot decisions (golden `--first-diff --own`, the editor's trace). Rejected; its one strength, exact timing,
is kept for grading (the cast hook in T2).

A fourth, separate hint rules per class (Hekili-like), contradicts the owner's "one truth" and is not considered.

## The design

### The advisor (src/engine/advice.ts, new; casters.ts split)

- **The human's rotation.** At `buildScenario`, the controlled unit with a rotation for its spec gets
  `unit.ai.advisor = { rotation }`: a copy of `ROTATIONS[spec]` with the playbook's judgement for his name
  (`withJudgement`, as `enableCasters` does for bots). Never `unit.ai.rotation`. `decideFor` throws for a controlled unit
  that has a `rotation` (a guard: the runner must never cast for the human).
- **His aim** (ours; bots.ts holds the bots' kill order, which does not apply to a human who picks his own target):
  - a healer (role healer): `{ heal: true }` in the fight, as bots.ts l.517;
  - anyone else: his selection (`unit.target`) when it is a living attackable unit, else hold `target`;
  - before combat (`world.combatStart === null`) the opener must not make anyone but the puller pull the boss
    [Fable, 7 Dec 2026]: in a lab (BossModule.lab, the dummy) his opener is shown whenever an enemy is selected; in a boss
    run only for the slot the playbook has pulling (`run.slotOf[unit] === run.slotOf[run.puller]`); everyone else, and a
    healer, holds with a new hold `pull`, worded "waits for the pull" / "wartet auf den Pull" (rotation.ts `Hold`,
    labels.ts `holds`; no bot ever holds with it);
  - charmed or incapacitated: the bots' holds (`charmed`, `incapacitated`), by the same tests bots.ts uses.
  The threat hold (`overThreat`), the heal pool and the healing profile come from the shared core unchanged: the human's
  slot is in `run.slotOf`, so `poolOfUnit` gives his slot's pool.
- **`adviceFor(world, unit, at): Advice`**, pure:
  - `now`: the bots' decision at `at`. Free (no cast, no GCD running): `decideFor`'s full ask; under the GCD or a cast: the
    off-GCD ask (`casterOffGcdDecider`'s mode: Rune Strike, Blood Tap, Empower Rune Weapon may be chosen).
  - `next` (only while locked by a cast or the GCD): the same views, with castability asked at the moment he is free
    (`free = max(the GCD's end, the cast's end)`) and the cast under way taken as finished. Conditions are read at `at`
    [ours, I: near a threshold the choice can change by the time he is free; it is exact again the step the GCD ends].
    Needs two default-off options, golden-neutral: view.ts `casterView(..., { askAt })` and castable.ts
    `planCast(..., { ignoreOwnCast })` (skips the `state.casting` refusal at l.178). The cast's own cost is not yet paid at
    `free` [I].
  - `hold`: why there is no advice (the `Hold` words).
  - Each decision carries the entry id, spell, target and the trace `above`, as the bots' do.
- **The coach system** (`coach`, src/engine/coach.ts, last in scenario.ts `systemsFor`, so it reads the world as the step
  leaves it, the world the HUD then draws): for every controlled unit with
  an advisor, `adviceFor` at the step's time, kept in `unit.ai.advice` (plain data, for the HUD) and emitted as an `advice`
  event when its entry, spell, target, readiness or hold changes. A world without a controlled unit does nothing: the
  golden runs are unchanged by construction, and checked.

New stream events (stream.ts; after the channel-guard stage that edits that file has landed):
```
type AdviceCast = { entry: string; spell: number; target: number };
| { t; e: "advice"; unit; at; locked: boolean; now?: AdviceCast; next?: AdviceCast; hold?: Hold }
| { t; e: "clientCast"; unit; at; spell; target: number | null;
    advised: { entry: string | null; spell?: number; target?: number; hold?: Hold }; fit?: boolean }
```
`locked`: a cast or a GCD runs; `now` while not locked is a cast he could begin at this moment (T2's idle time reads
`!locked && now`). `clientCast` is T2's (below).

### The hint in the HUD (Hud.ts)

- **The button.** The advised spell's button gets its own glow (a class `advised`, a colour distinct from `.lit`, the
  client's IsCurrentSpell, and `.flash`, the press). Locked: `next` glows steadily, and an off-GCD `now` (Rune Strike)
  gets a second, pulsing marker [Fable, 7 Dec 2026, Q6]. Free: `now` glows. A spell the advice names that is not on the bar is an error
  (a test pins every rotation spell, judgement choices included, to its spec's bar).
- **The target** (the healer's question). `heal`, `shield`, `cure`, `mainTank`: the advised member's raid row gets the same
  glow (raidFrames.ts rows; a pet target, healTarget.ts l.108–120, glows its owner's row with the pet's name in the line).
  `self`: the player frame. `aim`: the target frame. When the advised target is not his selection, the line names it, so he
  clicks the row first (a raid frame's click selects, inputs.ts). A self entry needs no click (autoSelfCast, clientInput.ts (h)).
- **The line** under the bar, above the order line: `{spell} → {target}: {why}`.
  - Spell names from Spell.dbc; unit names from the engine's units (the playbook's raid names) and creature_template_locale.
  - Why: the chosen entry's conditions in words (`condText`, joined by the labels' `and`); its notes (`Entry.notes`, both
    locales, `{spell:…}` filled by names.ts `fillNames`) as the line's tooltip, as the Rotation tab shows them; an entry with
    no conditions: our new label "highest ready spell of the priority" /
    "höchster bereiter Zauber der Priorität"; a hold: `holdText`; nothing castable: "wait: {refusal of the highest wanted
    entry}" (the trace's first `refused`, `labels.rotation.refusals`).
  - hudSpells adds every spell the rotation's conditions and notes name (a server-only aura by `usableSpellOf`'s client
    spell), so every word resolves.
- **Assist level**: a small visual switch beside the sound switch with TRAINING-DESIGN §2.6's three levels under their
  names there, and no other names [Fable, 7 Dec 2026]: **full** = the button glows and the line shows; **hints only** = the
  button glows, no line; **none (exam)** = nothing. Our words: enGB "Full", "Hints only", "None (exam)"; deDE "Voll",
  "Nur Hinweise", "Keine (Prüfung)". Kept in localStorage; default full [Fable, 7 Dec 2026, Q6]. The review works at every
  level.
- New labels go into the HUD's `LABELS` (enGB and deDE) and docs/BROWSER-TEXT.md; condition words stay tactics/labels.ts's
  (imported, as rotationWords.ts already imports from src/tactics).

### The review (src/engine/review.ts, new; pure over events)

An **attempt** is a run of the training page from the pull until the fight is over, the human dies, or he ends it ("End
attempt" button). `reviewOf(events, unit, rotation, span)` reads the stream only.

1. **Agreement (decisions).** The runner gains an optional advise callback (`spellRunner(decide, offGcd, advise?)`, injected
   by scenario.ts as the deciders are; no import cycle into spellQueue.ts). Wrapped around `begin` for a client request
   only (direct or from the queue): the advice is computed at the cast's exact ms before it begins, and on success a
   `clientCast` event carries it. This is exactly the bot's decision at that ms (approach C's strength, without its costs).
   - Agreement = clientCasts whose spell is the advised spell / clientCasts of rotation spells. Casts of spells the rotation
     does not name (taunts, interrupts, Icebound Fortitude: the playbook's rules, not the rotation) are listed apart.
   - The confusion list: advised entry → what he cast, most frequent first ("Icy Touch (Frost Fever missing) → Heart
     Strike: 4×"). Casts of an `off` entry are named as such.
   - Healers: `fit` = the advised entry's conditions also hold over his actual target's view (the same `evaluate`) (ours),
     the headline; the exact match of the pick is shown beside it [Fable, 7 Dec 2026, Q3].
   - Refused presses (client or server) are not casts; their count is shown apart ("presses refused: 31, mostly Not yet
     recovered").
2. **Idle GCD time.** From the `advice` events: the time in combat, alive, not `locked` with a `now` cast and no `clientCast` beginning,
   in seconds and percent of combat time. Step resolution (50 ms) [I]. It includes his reaction after each GCD: that is the
   figure to train down.
3. **Missed procs**, from the rotation's data: a proc is (a) the aura of a `buff … up: true` or `stacksAtLeast` condition
   (Clearcasting → Lifebloom, Hot Streak → Pyroblast, Nature's Swiftness → Healing Touch, Inner Focus → Divine Hymn), and
   (b) a cast spell's `casterAuraSpell` (Rune Strike's window 56817, a server-only aura: data.ts isServerOnlySpell; its
   `aura` events still exist in the engine). A window opens and closes with the human's `aura` events for it; it counts as
   used if a clientCast of the entry's spell began inside it, else missed. Expiry and consumption by another spell are not
   told apart [simplified].
4. **Kept-up auras: debuffs, HoTs, shields.** From the rotation's data: an aura counts when an entry at `aim`, `self` or
   `mainTank` checks it with `up: false`, `remainsBelow` or `stacksBelow` and its own cast applies it (an APPLY_AURA or a
   trigger effect in Spell.dbc), and when a `self` or `mainTank` entry's cast applies an aura whose duration covers its
   cooldown (Holy Shield, Sacred Shield, Power Word: Shield on the main tank). Per aura: uptime in combat (the human's own,
   `aura` events with his `source`, on that holder), lapses (gaps), and the bot's uptime from the baseline. A test pins the
   list per spec (expected: DK Frost Fever and Blood Plague; paladin Sacred Shield and Holy Shield; druid Rejuvenation,
   Lifebloom and Regrowth on the main tank; priest Power Word: Shield on the main tank and Inner Fire). Prayer of Mending
   jumps by design and is excluded by name (ours).
5. **Output against the bot.** The bot baseline is `simulate` with the same seed, start, difficulty and playbook and no
   `controlled`: the same named unit in the same slot as a bot with the same rotation. Run at the attempt's end in a Web Worker
   for the attempt's length [Fable, 7 Dec 2026, Q5]. Compared per second of combat: damage done (to enemies), effective healing (`amount`
   − `overheal`) and overheal share, damage taken (tanks), deaths, the fight's result; and casts per minute by spell, side by
   side. The run diverges from the bot's at his first different action (and per-unit random streams, rng.ts l.56, keep the
   others' rolls their own until the fight state differs): so per-attempt totals and decision agreement are compared, never
   moment by moment. The review says so in one line.
6. **Entries not exercised here**: entries neither he nor the bot ever had chosen (on the dummy: Rune Strike, Rune Tap,
   Hammer of Wrath), so the owner sees what the room cannot teach.

The review panel (src/training/Review.ts): after the attempt, over the paused world; the six blocks with spell names and
icons from Spell.dbc, our labels in enGB and deDE; buttons "Again, same seed", "New seed", "Close". A headless twin,
`node tools/review.ts --playbook <file> --slot mt --cls deathknight --seed 7 --seconds 120 --follow`, plays a scripted human
who presses the advised button each step through `applyInputs` (the real client path) and prints the same review: the check
that agreement is near 100 % and the output near the bot's.

### Dummy practice (start page, training page)

- **What the dummy fits.** The tanks' damage rotations: the DK (slot mt, Valdris) and the paladin (slot ot, Durgur). Not
  the healers (no healer in its raid, nobody takes damage), and not the entries that need incoming hits or a falling health
  (Rune Strike, Rune Tap, Lay on Hands, Hammer of Wrath). The Fire Mage would fit best and has no bar yet.
- **Start page.** A character is offered for a boss only if the playbook's raid holds that class in that slot and his spec
  has a bar (today the list is fixed: choosing a healer on the dummy throws in buildScenario, "the slot healers holds no
  druid"). An unavailable one shows our reason, which says where to go instead [Fable, 7 Dec 2026]: "not in this room;
  healers practise in a boss run until the healing room exists" / "nicht in diesem Raum; Heiler üben in einem Bosskampf,
  bis es den Heilraum gibt".
- **Practice controls** (visual, on the training page while the boss is a lab): attempt length 60 / 120 / 180 s or free,
  "End attempt", "Again, same seed", "New seed". The seed is in the address (`&seed=`), as today.
- The review opens at the attempt's end; its "not exercised here" block names what the room cannot teach.

### Hooks for the lessons (later, not built)

- Advice and review are keyed by the rotation's entry ids: a lesson can attach text and sources to entries (the
  `RotationSource` shape, both locales, following established guides with sources recorded).
- `adviceFor` takes the rotation as an argument: a lesson step can pass a filtered rotation ("only keep the diseases up").
- `reviewOf` returns data per entry: a lesson's pass criteria are thresholds over it.
- The start page's practice entry carries a `lesson=` parameter later.

## Stages

Each ends in something checked in the running browser (the `web` preview server, the training page), plus tests.

**T1: the hint.** casters.ts split (`rotationDecision`, `decideFor`, the controlled-unit guard); advice.ts (`adviceFor`,
the human's aim, `now`/`next`); view.ts `askAt` and castable.ts `ignoreOwnCast` (default off); the advisor rotation at
buildScenario; the coach system; the `advice` event; Hud.ts button and target glows, the line, the assist switch;
hudSpells' condition spells; labels and BROWSER-TEXT.md.
- Browser: `training.html?locale=deDE&boss=dummy&start=pull&slot=mt&cls=deathknight&seed=7`: before the pull with the
  dummy selected, Icy Touch glows with the line "{Frost Fever's deDE name} von mir ist nicht auf dem Ziel (und keiner
  unterwegs)" (labels.ts l.541, the name from Spell.dbc); after it, Plague Strike; with both
  diseases up, Death Strike or Heart Strike as the runes allow. The same in enGB. Marrowgar as the Discipline Priest
  (`slot=healers&cls=priest`): the advised member's raid row glows; clicking it and pressing the key casts at him. The
  switch's three levels. `training.frameTimes` before and after. The coach's cost per step is measured where it is most
  expensive, a healer with a 25-member pool (the pool and group views) [Fable, 7 Dec 2026], besides the DK on the dummy and
  the priest in the 10-player raid; the target is under 1 ms per step [I], reported with the numbers. RAID_MAX is 10 today
  (raid.ts l.27), so the 25-member case adds 15 players to a built world for the measurement only.

**T2: the review.** The runner's advise callback and `clientCast`; review.ts; the baseline worker; Review.ts; "End attempt";
tools/review.ts.
- Browser: a 60 s DK attempt on the dummy, ended by the button; the review shows agreement, idle time, the diseases'
  uptime against Valdris's, damage per second against his, casts per minute side by side; "Again, same seed" starts the
  same fight. Marrowgar as the druid: the healing block with effective healing and overheal.

**T3: dummy practice.** The start page's availability per boss, the practice controls, the "not exercised here" block.
- Browser: the dummy's page offers the DK and the paladin, the healers greyed with the reason; a 120 s attempt ends by
  itself and opens the review.

Later, not in this design: the healing room (a stage after T3) and a sparring dummy decided with it [Fable, 7 Dec 2026, Q1, Q2]; the human run in the stream and its replay (its own stage, see Gaps); the lessons.

## Tests

- `tests/engine-advice.test.ts`
  - Purity: for each human spec, a run with the coach and the same run without it, with the same scripted presses, give
    the same events apart from `advice`, the same random states, and the same serialised world at the end (the world as
    JSON without the events and without the advisor's own keys) [Fable, 7 Dec 2026]: `readingAuras` sets and restores a
    module cache, and castability reads much state, so events and random states alone could miss a change.
  - Bot agreement: in bot runs (dummy, Marrowgar; DK, paladin, druid, priest), a test decider wraps `decideFor` and asks the
    pure core with the bot's own aim at the same ms: the same entry, spell and target at every decision.
  - `next`: on the dummy (a world that does not change during the GCD), `next` during the GCD equals the bot's decision at
    its end.
  - The guard: `decideFor` throws for a controlled unit with `ai.rotation`.
  - The human's aim: healer `heal`; an enemy selected; nothing selected (hold `target`); before combat with and without a
    selection.
- `tests/training-hud-bar.test.ts` (extended): every rotation spell of the four specs, the judgement choices included, is
  on its bar; hudSpells holds every condition spell; the why line for each condition kind in enGB and deDE.
- `tests/engine-review.test.ts`: agreement, idle time, proc windows and kept-up auras over small built streams; the
  kept-up and proc lists per spec (pinned); `clientCast` only for client requests, direct and queued, with the advice at
  the cast's ms.
- `node tools/review.ts … --follow` on the dummy (DK, paladin) and Marrowgar (druid, priest): agreement at least 95 % and
  output within 10 % of the bot's [I: the scripted human presses at step times, the bot at exact ms].
- `node tools/golden.ts`: all 36 hashes unchanged after T1 and T2.
- T3: the start page's availability as a pure function over the playbook's raid and the bars.

## What stays out

The lessons and their tips; hints for the playbook's orders (taunts, interrupts, movement: the order line exists, §2.6);
the Fire Mage's, Frost DK's and hunter's HUDs (their own stages); a healing or sparring room (a stage after T3); replay
of a human run (its own stage, see Gaps); a band of bot runs over several seeds; grades or scores; multiplayer; DBM; key
rebinding; sound cues.

## Gaps

- **The human's requests and movement are not in the stream**, so a human run is not yet the run log, replay and rewind the
  owner decided the stream is (AGENTS.md "Our own engine"; TRAINING-DESIGN §8) [Fable, 7 Dec 2026] — not modelled —
  stream.ts, training/main.ts `beforeStep` (l.240–263) — scheduled as its own stage after T3: the human's requests (T2's
  `clientCast` is the first half: what began, and when) and his movement into the stream, then a replay that rebuilds
  the run from seed plus stream.
- **`next` reads the conditions at `at` and the castability at the free moment, without the cost of the cast under way**
  — simplified [I] — engine/advice.ts — this design.
- **The dummy's health never moves**: entries on the target's health (Hammer of Wrath) never come — not exercised —
  bosses/dummy — npc_training_dummy (npcs_special.cpp l.319–321), tools/sim.ts run of 7 Dec 2026.
- **The dummy never attacks**: Rune Strike, Rune Tap, Lay on Hands, Barkskin, Desperate Prayer, Holy Shield's charges never
  come — not exercised — bosses/dummy — the same.
- **No healer practice room** (no healer in the lab's raid, no damage to heal) — not built; a stage after T3 (a lab
  with a recorded damage tape) [Fable, 7 Dec 2026, Q1] — server/playbooks/dummy.json, engine/bosses — this design.
- **The start page offers a healer on the dummy and buildScenario throws** — known wrong — training/main.ts `startPage`,
  scenario.ts l.142–147 — this design (fixed in T3).
- **The Fire Mage has no bar**: no hint, no practice — missing — training/actionBar.ts ACTION_BARS — GAPS.md status table.
- **Proc windows do not tell expiry from consumption by another spell** — simplified — engine/review.ts — this design.
- **Idle time at step resolution (50 ms)** — simplified — engine/review.ts — this design.
- **The bot baseline is one seed; no spread** — simplified — training baseline worker — this design.
- **The heal target's grading ("fit") is ours** — simplified (Fable approved it as the headline, 7 Dec 2026, Q3) —
  engine/review.ts — this design.
- **The hold words are the bots' ("waits for the fight")**, shown to a human (only `pull` is new) — simplified —
  tactics/labels.ts — this design.
- **No 25-player raid** (RAID_MAX 10): the coach's 25-member cost is measured on an enlarged built world, not a fight —
  not checked — raid.ts l.27 — [Fable, 7 Dec 2026].

## Fable's answers

The questions put to Fable, with her answers of 7 Dec 2026; they stand in the text above where it cites them.

1. **A practice room for healers.** Yes to (a) [Fable, 7 Dec 2026, Q1]: a lab where the raid stands still and takes a
   recorded damage tape (the damage events on players of a bot run of a boss, replayed through the damage path so absorbs
   count; ours), its playbook made by the owner; a stage after T3. Healers stay unavailable on the dummy until then.
2. **Tanks on a dummy that never swings.** Yes [Fable, 7 Dec 2026, Q2]: the mechanics that need incoming hits (Rune Strike,
   Rune Tap, Lay on Hands) stay with boss runs; the review's "not exercised here" names them. A sparring dummy is decided
   together with Q1's room.
3. **Grading a healer's target.** Yes [Fable, 7 Dec 2026, Q3]: "fit" (the advised entry's conditions also hold at his
   target) is the headline, the exact match of the chooser's pick beside it.
4. **The hint before the pull.** Yes on the dummy; in a boss run only for the pulling slot [Fable, 7 Dec 2026, Q4 and
   correction 1]; everyone else holds with "waits for the pull".
5. **When the bot baseline runs.** Yes, at the attempt's end in a Web Worker [Fable, 7 Dec 2026, Q5].
6. **Assist defaults and the second marker.** Yes to both [Fable, 7 Dec 2026, Q6]: on by default (level "full") with the
   visible switch, and a second, pulsing marker for an off-GCD spell during the GCD.
