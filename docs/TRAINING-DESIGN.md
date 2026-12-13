# Training design: the bots and the tactics tool

20 Nov 2026. A design from first principles for how the bots are controlled and how the owner says
how a fight is played, then mapped onto today's code in stages.

Marks: **[V]** I read it in the code or it was measured live (NIGHT-REPORT); **[I]** inferred, not
checked. Tactics named for Sindragosa and the Lich King are from general knowledge [I] and only
prove the language; real plans need the guides and the owner's video first.

---

## 1. Principles

1. **One director, and the plan is the only reason a bot moves.** mod-playerbots is the body
   (rotation, healing, threat, pathfinding). Where a bot stands, what it attacks and which special
   button it presses come from the plan. A bot without an order holds still.
2. **Realism beats exactness.** An order states an intent with a tolerance ("near this spot, within
   3 yd"), is corrected once, and is then left alone. Nobody re-aims to the pixel. Bots react with a
   human delay (0.3–0.6 s), walk instead of snapping, and a spot that swings with the boss only
   follows after he has really turned.
3. **Deterministic.** The same events give the same decisions: stages are latched, slot assignment is
   fixed for a run, and the director's own randomness (reaction jitter) comes from the run's seed.
   The boss stays as random as AzerothCore makes him.
4. **Every decision can be explained.** At any moment each bot has one active order per channel
   (move, target, cast), and each order knows the sentence of the plan it came from and what it
   overrode. "Why is this bot here?" is one click, live and in replay.
5. **Boss knowledge is data.** No tactics in C++. C++ holds engine abilities only (walk a path, cast
   a capability, break line of sight). A new boss is a boss sheet and a playbook.
6. **The real engine is the truth.** The browser previews geometry only. What counts is a run on the
   server, checked automatically.
7. **Iteration in seconds.** A plan change is live in 1 s (hot reload exists [V]). A server change
   must be under a minute. A change that needs a rebuild is a design smell.
8. **A bad plan cannot break a run.** The plan is validated on load; the last good one stays; an
   order that cannot be resolved (spot off the floor, slot empty) becomes "hold" plus a logged
   `plan-error`, never a crash or a random walk.
9. **The trainee is a slot like any other.** The director plans for humans too; they get the plan as
   guidance and are graded by the same checks.

What "perfect" does not mean: perfect bot play. It means the owner's intent is carried out, visibly
and repeatably, and deviations are found by the machine, not by watching.

---

## 2. The bot control model

### 2.1 Layers

```
 playbook (owner's tactics)  +  boss sheet (facts about the boss)
                 │
        ┌────────▼─────────┐   events   ┌───────────────────────────┐
        │     DIRECTOR     │◄───────────│ EVENT BUS (server hooks)  │
        │ one per run,     │            │ casts, auras, spawns,     │
        │ tick 200 ms      │            │ deaths, boss timers, hp   │
        └───┬──────────┬───┘            └───────────────────────────┘
   orders   │          │ guidance + grading
        ┌───▼───┐   ┌──▼──────┐         ┌───────────────────────────┐
        │ bots  │   │ humans  │         │ RUN LOG (ticks, events,   │
        │ (body:│   │ (client │────────►│ decisions, checks)        │
        │ mod-  │   │ markers)│         └───────────────────────────┘
        │ playerbots)                    
        └───────┘
```

**Stays with mod-playerbots:** class rotations, healing, cooldown use, threat, gear and spec,
`MoveTo` pathfinding, and the "avoid aoe" reflex. Its `Engine` picks the highest-relevance action
and multipliers can veto [V]; we keep using exactly those two handles (one strategy, one
multiplier), as today's patch does [V].

**We own:** who is which slot, the stage of the fight, every position, target priority, and every
mechanic-specific button. mod-playerbots' own ICC strategy (16 000 lines of per-boss actions [V]) is
not used for tactics; single actions of it can be allow-listed by name where they are a real skill
(entering a Gunship cannon, Valithria's portals).

### 2.2 The director's tick

Runs on the instance map's thread every 200 ms (`AllMapScript::OnMapUpdate` exists [V]), so it never
runs beside the bots' AI.

1. **Events in.** Drain the bus into *facts*: "boss is casting X", "aura X on Y since t", "unit of
   entry E alive", "timer T due in 4.2 s", "boss hp 34 %", counters ("moves arrived since storm
   began").
2. **Stage.** Evaluate the stage list top to bottom, first match wins, as the owner knows it today.
   New: the result is **latched**. A change needs the new stage to hold for 2 ticks and the old one
   to have lasted 1 s; conditions on a cast start or an aura switch at once. No flicker.
3. **Assignment.** Static slots are filled once at the start (and when someone joins or leaves).
   Dynamic slots ("whoever has Frost Beacon") are refilled from facts each tick, in a stable order
   (time the debuff landed).
4. **Orders.** For each actor collect the orders of: reactions, mechanic rules whose condition
   holds, the stage. Arbitrate per channel (2.4). Resolve anchors to world positions.
5. **Realism filter.** A move order is re-issued only when its resolved spot moved by more than its
   tolerance. Boss-relative frames turn only after the tank's direction has changed by more than
   20° for 1 s (parameters). This is the cure for the hunters who moved 50 % of the time [V].
6. **Out.** Bots read their order set (a lookup; today each bot recomputes phase, assignment and
   spot itself on every AI update [V]). Humans get it as guidance. Every change of an order is
   logged with its reason.

### 2.3 Order kinds and how each is executed

| Order | Meaning | Execution |
| --- | --- | --- |
| `place` | Stand at an anchor (2.5) within a tolerance, optionally facing something, optionally "be there by" a time | The training move action (exists [V]) |
| `path` | Walk drawn waypoints once, or loop them (kiting) | Next waypoint when within 2 yd; same action |
| `formation` | A group slot as stack, spread (min distance), line, arc, circle, or numbered positions | Director hands each member its own `place` |
| `target` | Kill order: a list of unit names, "boss", or "the unit holding player X" | Sets playerbots' target values (`rti target`, `current target` exist [V]) |
| `hold-fire` | No damage (all, or on named units, or below a boss hp) | Multiplier vetoes damaging casts; attack stopped; pets passive |
| `interrupt` | Slot interrupts spell S, in a rotation | On the cast-start event the director casts the class's interrupt |
| `taunt` | Take the boss on a condition (N stacks on the other tank, an event) | Director casts the class taunt (`TauntOf` exists [V]) and moves the main-tank mark [V] |
| `cast` | Use a capability or spell on a condition | Director casts directly, as Disengage today [V] |
| `defensive` | A `cast` with capability `defensive-major/minor`, `immunity`, `sprint` | Same |
| `soak` / `avoid` | Stand in / never enter a zone | `soak` is a `place`; `avoid` is a hard constraint (2.4) |
| `dispel` | Who dispels what, and when ("only when the target is within 5 yd of the adds") | Multiplier vetoes other dispels; director casts when due |
| `heal` | Healer assignment (tanks, a group, a debuffed player) | playerbots' `focus heal targets` [V] |
| `allow` | A named playerbots behaviour may run (vehicles, portals) | The allow list (exists [V]) |
| `mark` | Raid icon on a unit or player | Group target icon |

**Capabilities** map a word to each class's spell (`taunt`, `interrupt`, `disengage`, `sprint`,
`dispel-magic`, `defensive-major`, …) in one shared data file, so the plan never names class spells.

### 2.4 Conflicts

Per actor and channel exactly one order wins. Ranking, highest first:

1. **Hard constraints**: `avoid` zones and the floor. A spot inside one is moved to the nearest safe
   point within the order's tolerance; if there is none the bot holds and `plan-error` is logged.
2. **Reflexes**: allow-listed body reactions ("avoid aoe": step out of what you stand in).
3. **Reactions**: one-shot, time-critical orders (Disengage out of the charge).
4. **Mechanic rules**, by their priority, then by how specific the slot is (named player > dynamic
   slot > static slot > role).
5. **The stage's order.**

The loser is kept as "suppressed by …" for the why-view. After a higher order ends, the actor
returns to the lower one, but only once the new spot differs by more than the tolerance (no
shuffle back by half a yard).

### 2.5 Anchors

Everything positional is "anchor + offset":

- a room point;
- the **boss** in his tank frame (0° in front, 180° his back, as today [V]), with the frame latch
  of 2.2;
- a named spot ("boss spot", "right bait");
- a unit by name ("nearest Ice Tomb", "each Bone Spike");
- a slot's player ("the main tank", "the Frost Beacon target");
- where something happened ("where Defile was cast");
- the boss's movement destination (a charge; `MoveSpline::FinalDestination` exists [V]);
- **cover**: behind unit A as seen from B (line of sight).

### 2.6 Humans

A human claims a slot on the start page. The director computes the human's orders like a bot's and
sends them to the client: a ground ring on the spot, a line to it, the order's note as a short
text when it becomes active, the kill target highlighted. Assist level is a setting: full, hints
only, none (exam). Grading uses the same expectations as for bots (5). With several humans, each
claims a slot; unclaimed slots are bots. Nothing else changes.

### 2.7 Skill levels

Opinion: **no random mistakes.** Random sloppiness destroys the two things this product stands on:
"exactly as the owner specifies" and automatic checking. Bots are precise, with human timing.
Mistakes for training come later as **scripted faults** in the run's settings ("the other tank
taunts 3 s late", "one healer dies at the storm", "a damage dealer stays in Coldflame"), each
deterministic and named in the report. The language reserves `faults`; nothing is built until the
core is solid.

---

## 3. The tactics language (playbook v3)

### 3.1 Shape: stages plus mechanic rules; the timeline is a view

- **Stages** are the mutually exclusive situations of the fight (today's phases): checked in order,
  first match, latched. They give every slot its base orders.
- **Mechanics** are rules that apply on top of any stage while their condition holds, usually to a
  dynamic slot: "whoever has Frost Beacon goes to tomb position n". Without them every stage would
  have to be multiplied by every debuff.
- **A pure timeline is wrong as the model**: boss timers are random ranges and phases hang on
  health. But a timeline is the right *picture*: the editor draws stages and abilities on the
  boss's expected timers, and conditions may refer to timers ("5 s before Bone Storm").

### 3.2 Two files per boss

- **Boss sheet** `server/bosses/<boss>.json`, written once from the AzerothCore script: creature
  entries, spell ids, the boss AI's timer ids, counters, room, start recipes, hazards. It gives the
  editor its vocabulary: the owner picks "Bone Storm", never 69076.
- **Playbook** `server/playbooks/<boss>/<name>.json`, the owner's tactics. Several per boss ("RG 25",
  "10 NH safe").

### 3.3 Conditions

Small and closed, so the editor can show each as a sentence:

`{casting: S}` · `{aura: S, on: who}` · `{stacks: S, on: who, atLeast: n}` · `{timer: T, within: s}` ·
`{after: <condition>, for: s}` · `{alive: U}` / `{count: U, atLeast: n}` · `{hp: who, below: pct}` ·
`{counter: C, below|atLeast: n}` · `{run: "countdown"}` · `{stage: id}` · `{moving: who, towards: who, within: yd}` ·
`all` / `any` / `not`. Variants: `only: {difficulty, size}` on any stage, mechanic or order.

### 3.4 Marrowgar, complete

Boss sheet (excerpt; `timers` are the stock AI's event ids, 5 = `EVENT_WARN_BONE_STORM` [V]):

```json
{ "boss": "marrowgar", "map": 631, "entry": 36612,
  "spells":  { "bone-storm": [69076], "coldflame": [69146], "impaled": [69065], "saber-lash": [69055, 70814] },
  "units":   { "coldflame": [36672], "bone-spike": [36619, 38711, 38712] },
  "timers":  { "bone-storm": 5, "bone-spikes": 2, "coldflame": 3, "enrage": 9 },
  "counters":{ "charges": { "count": "boss-move-arrived", "resetOn": { "auraApplied": "bone-storm" } } },
  "starts":  { "pull":   { "countdown": 10, "gather": "entrance" },
               "storm":  { "countdown": 3, "stage": "storm-soon", "setTimer": { "bone-storm": 5 } },
               "spikes": { "countdown": 3, "stage": "normal", "setTimer": { "bone-spikes": 5 } } },
  "hazards": [ { "unit": "coldflame", "radius": 4 } ] }
```

Playbook:

```json
{ "version": 3, "boss": "marrowgar", "title": "Rising Gods stack",
  "sources": ["https://www.youtube.com/watch?v=VV0O787IMDk", "https://warcraft.wiki.gg/wiki/Lord_Marrowgar"],
  "spots": { "boss": [-410.8, 2211.3], "entrance": [-331.0, 2211.1],
             "tank": [-424.4, 2211.3], "right": [-390, 2179.3], "left": [-398.4, 2247], "mid": [-396.8, 2211.1] },
  "allow": ["avoid aoe"],
  "slots": [
    { "id": "mt", "who": { "role": "tank", "index": 1 } }, { "id": "ot", "who": { "role": "tank", "index": 2 } },
    { "id": "bait", "who": { "role": "hunter", "index": 1 } },
    { "id": "hunters", "who": { "role": "hunter" } },
    { "id": "stack", "who": { "role": ["melee", "ranged", "healer"] } } ],
  "stages": [
    { "id": "countdown", "when": { "run": "countdown" },
      "orders": { "mt": [{ "place": { "pullRange": "boss", "towards": "entrance" }, "tolerance": 1 }], "*": [{ "stay": true }] } },
    { "id": "storm-first-hc", "only": { "difficulty": "heroic" },
      "when": { "all": [{ "aura": "bone-storm", "on": "boss" }, { "counter": "charges", "below": 1 }] },
      "orders": { "mt": [{ "place": "left" }], "ot": [{ "place": "right" }], "bait": [{ "place": "right" }],
                  "hunters": [{ "place": "mid" }], "stack": [{ "stay": true, "note": "Do not chase him." }] } },
    { "id": "storm", "when": { "aura": "bone-storm", "on": "boss" },
      "orders": { "mt": [{ "place": "left" }], "ot": [{ "place": "right" }], "bait": [{ "as": "hunters" }],
                  "hunters": [{ "place": "mid" }], "stack": [{ "stay": true }] } },
    { "id": "storm-soon-nh", "only": { "difficulty": "normal" },
      "when": { "any": [{ "timer": "bone-storm", "within": 5 }, { "casting": "bone-storm" }] },
      "orders": { "mt": [{ "place": "tank" }], "ot": [{ "place": "right", "note": "Run right before his cast." }],
                  "hunters": [{ "as": "stack" }], "stack": [{ "place": { "boss": [4.6, 180] } }] } },
    { "id": "storm-soon-hc", "only": { "difficulty": "heroic" },
      "when": { "any": [{ "timer": "bone-storm", "within": 5 }, { "casting": "bone-storm" }] },
      "orders": { "mt": [{ "place": "tank" }], "ot": [{ "as": "mt" }], "bait": [{ "place": "right" }],
                  "hunters": [{ "as": "stack" }], "stack": [{ "place": { "boss": [4.6, 180] } }] } },
    { "id": "pull", "when": { "after": { "run": "engaged" }, "for": 2 },
      "orders": { "mt": [{ "stay": true }], "*": [{ "asIn": "normal" }] } },
    { "id": "normal", "when": "always",
      "orders": { "mt": [{ "place": "tank", "holdBoss": { "spot": "boss", "off": 10, "once": true } }], "ot": [{ "as": "mt" }],
                  "stack": [{ "place": { "boss": [4.6, 180] }, "note": "Stack in his back." }],
                  "hunters": [{ "place": { "boss": [37.5, -164] }, "note": "At his side: Coldflame runs away from the stack." }] } } ],
  "mechanics": [
    { "id": "disengage-bait", "only": { "difficulty": "heroic" }, "slot": "bait",
      "when": { "all": [{ "stage": "storm-first-hc" }, { "moving": "boss", "towards": "self", "within": 10 }] },
      "orders": [{ "cast": "disengage", "awayFrom": "boss", "once": "per-charge" }] },
    { "id": "spikes", "when": { "alive": "bone-spike" }, "slot": ["stack", "hunters"],
      "orders": [{ "target": ["bone-spike", "boss"] }] } ],
  "expect": [
    { "id": "boss-on-spot", "while": { "stage": "normal", "settled": 10 }, "check": { "within": ["boss", "boss-spot", 12] } },
    { "id": "stack-holds", "while": { "stage": "normal", "settled": 10 }, "check": { "onOrder": "stack", "share": 0.95 } },
    { "id": "no-flame-in-stack", "while": { "not": { "aura": "bone-storm", "on": "boss" } }, "check": { "noDamage": "coldflame", "on": "stack" } },
    { "id": "first-charge", "only": { "difficulty": "heroic" }, "check": { "eventTarget": "charge-1", "is": "bait" } },
    { "id": "spikes-freed", "check": { "diesWithin": ["bone-spike", 8] } },
    { "id": "calm", "check": { "movingShare": { "stage": "normal", "below": 0.10 } } } ],
  "tips": { "tank": "Hold him on his spot, facing away from the stack. Share Saber Lash.", "stack": "…" } }
```

Everything in today's v2 file [V] maps one to one; `react`, `holdBoss`, `lead` and the nine
hard-coded trigger names become ordinary conditions and orders.

### 3.5 Sindragosa (sketch)

```json
"slots": [ { "id": "beacons", "who": { "aura": "frost-beacon" }, "order": "applied" },
           { "id": "unchained", "who": { "aura": "unchained-magic" } } ],
"stages": [
  { "id": "p3", "when": { "hp": "boss", "below": 35 }, "orders": { "raid": [{ "place": { "boss": [12, 150] } }], "mt": [{ "place": "tank" }] } },
  { "id": "air", "when": { "any": [{ "counter": "air-phase", "atLeast": 1 }, { "timer": "air-phase", "within": 3 }] },
    "orders": { "raid": [{ "place": { "cover": "ice-tomb", "from": "frost-bomb" }, "tolerance": 2 }, { "hold-fire": ["ice-tomb"], "until": { "counter": "bombs", "atLeast": 4 } }] } },
  { "id": "ground", "when": "always", "orders": { "mt": [{ "place": "tank", "face": "away-from-raid" }], "melee": [{ "place": { "boss": [8, 100] } }] } } ],
"mechanics": [
  { "id": "tombs", "slot": "beacons", "when": { "stage": "air" }, "orders": [{ "formation": { "positions": "tomb-spots" } }] },
  { "id": "tomb-p3", "slot": "beacons", "when": { "stage": "p3" }, "orders": [{ "place": "p3-tomb" }] },
  { "id": "grip", "slot": "raid", "when": { "after": { "casting": "icy-grip" }, "for": 6 }, "orders": [{ "place": { "awayFrom": "boss", "min": 26 } }] },
  { "id": "unchained", "slot": "unchained", "when": { "stacks": "instability", "on": "self", "atLeast": 4 }, "orders": [{ "hold-fire": "all" }] },
  { "id": "buffet-swap", "slot": "ot", "when": { "stacks": "mystic-buffet", "on": "mt", "atLeast": 5 }, "orders": [{ "taunt": "boss" }] },
  { "id": "buffet-reset", "slot": "raid", "when": { "all": [{ "stage": "p3" }, { "stacks": "mystic-buffet", "on": "self", "atLeast": 4 }, { "alive": "ice-tomb" }] },
    "orders": [{ "place": { "cover": "ice-tomb", "from": "boss" } }] } ]
```

Needed beyond Marrowgar: dynamic slots, numbered positions, `cover`, `awayFrom`, `hold-fire`,
stack-driven taunt. The stock script has the timers to hang it on (`EVENT_AIR_PHASE`,
`EVENT_ICY_GRIP`, `EVENT_FROST_BOMB` [V]).

### 3.6 The Lich King (sketch)

```json
"stages": [
  { "id": "winter", "when": { "aura": "remorseless-winter", "on": "boss" },
    "orders": { "raid": [{ "formation": { "arc": "edge", "spread": 5 } }, { "target": ["ice-sphere", "raging-spirit"] }], "ot": [{ "target": ["raging-spirit"] }, { "place": "spirit-spot", "face": "away-from-raid" }] } },
  { "id": "p3", "when": { "hp": "boss", "below": 40 }, "orders": { "raid": [{ "formation": { "spread": 8, "around": "centre" } }] } },
  { "id": "p2", "when": { "hp": "boss", "below": 70 }, "orders": { "raid": [{ "place": "centre-stack" }, { "target": ["valkyr", "boss"] }] } },
  { "id": "p1", "when": "always", "orders": { "mt": [{ "place": "p1-tank" }], "ot": [{ "target": ["shambling-horror", "drudge-ghoul"] }, { "place": "add-spot" }] } } ],
"mechanics": [
  { "id": "plague-run", "slot": { "aura": "necrotic-plague" }, "when": { "stage": "p1" }, "orders": [{ "place": { "unit": "shambling-horror" } }] },
  { "id": "plague-dispel", "slot": "dispeller", "when": { "aura": "necrotic-plague", "on": "any", "within": ["shambling-horror", 5] }, "orders": [{ "dispel": "necrotic-plague" }] },
  { "id": "defile", "slot": { "targetOf": "defile" }, "when": { "casting": "defile" }, "orders": [{ "place": { "awayFrom": "centre-stack", "min": 20 } }] },
  { "id": "defile-zone", "slot": "raid", "when": { "alive": "defile" }, "orders": [{ "avoid": { "unit": "defile", "radius": "live" } }] },
  { "id": "valkyr-stack", "slot": "raid", "when": { "timer": "summon-valkyr", "within": 5 }, "orders": [{ "place": "centre-stack" }] },
  { "id": "reaper", "slot": "ot", "when": { "aura": "soul-reaper", "on": "mt" }, "orders": [{ "taunt": "boss" }] } ]
```

Phases come from health as in the script (`PHASE_ONE…THREE`, `EVENT_SUMMON_VALKYR`, `EVENT_DEFILE`
[V]). It needs nothing the list in 2.3 lacks.

**Honest limit.** Gunship (cannons, rocket packs), Valithria's portals, the Putricide abomination
and Frostmourne's room are *skills*, not positions. They are built once as named behaviours (ours,
or an allow-listed playerbots action) with parameters from the playbook. I expect five to eight for
all of ICC [I]. That is engine ability, not per-boss tactics.

---

## 4. The tactics tool

### 4.1 What "sandbox" means

Three things, with clear jobs:

| | What | Good for | Limit |
| --- | --- | --- | --- |
| **Preview** | Browser only: geometry and travel times of the plan on the map | Editing without a server; instant | No combat; never claims truth |
| **Sandbox run** | The real engine, started from any start point, with controls: boss does no damage, freeze a boss timer, "cast Bone Storm now", pause, step, slow | Truth | No rewind |
| **Replay** | A recorded run from the log, any speed, backwards, with "why" | Analysis, regression, demo | Fixed to what happened |

A full browser-side combat simulation is rejected: it would be a second engine that is wrong in
exactly the details that matter (chase range 22.25 yd, aggro 23 yd, Coldflame targeting [V]).

**Can the server pause or slow time?** Not out of the box. But `Map::Update(t_diff, s_diff)` advances
creatures, auras, splines and boss timers by the passed diff [V], so a small core patch can scale
the diff of one instance map (0 = pause, 0.5 = half speed, one 200 ms step). Two caveats:
player cooldowns are end timestamps on the global clock (`SpellCooldown.end`,
`GameTime::GetGameTimeMS` [V]) and would keep running; and a client animates paths on its own
clock. We own the client, so it can take the time scale from the server, and cooldowns can be
shifted on resume [I]. Verdict: pause and step are feasible and worth it; slow motion is feasible
for our client only; rewind is not feasible. It is the last stage because replay gives 80 % of the
value earlier.

### 4.2 The workspace

A full page (`/tactics`), not a 440 px panel over the game [V]. Three modes on one map: **Plan**,
**Run**, **Review**.

```
┌ Lord Marrowgar ▾ │ Plan: Rising Gods stack ▾ │ 10 NH ▾ │  [Plan] [Run] [Review]      v14 ● saved   Share ┐
├───────────────────────┬──────────────────────────────────────────────┬───────────────────────────────────┤
│ STAGES (first match)  │                    MAP  [2D|3D]              │ OFF TANK in "Before Bone Storm"   │
│ ≡ Before the pull     │        ┌──────────────────────────┐          │                                   │
│ ≡ Storm, 1st charge HC│        │      ◆ boss spot         │          │ When  Bone Storm is 5 s away ✎    │
│ ≡ Bone Storm          │        │     (ring = his reach)   │          │                                   │
│ ▶ Before Bone Storm NH│        │  MT●                     │          │ ● goes to  [Right bait ▾]         │
│ ≡ Before Bone Storm HC│        │      ░stack░             │          │   tolerance 3 yd                  │
│ ≡ Pull                │        │                 ○ right  │          │   note: Run right before his cast │
│ ≡ Normal              │        │   OT ●- - - - - - ►○     │          │ + add order (target, cast, …)     │
│ + stage               │        │      6.1 s walk          │          │                                   │
│ MECHANICS             │        └──────────────────────────┘          │ CHECKS                            │
│ ⚡ Disengage the charge│  drag = place · Alt = relative to boss      │ ⚠ needs 6.1 s, lead is 5 s        │
│ ⚡ Bone Spikes         │  P = draw path · Z = draw zone · U = attach  │ ✓ on the floor  ✓ in heal range   │
│ + mechanic            │  to unit · M = use my position              │                                   │
│ SLOTS                 │                                              │ IN WORDS                          │
│ ● MT ● OT ● Bait      │                                              │ "5 s before Bone Storm the off    │
│ ● Hunters ● Stack     │                                              │  tank runs to the right bait."    │
├───────────────────────┴──────────────────────────────────────────────┴───────────────────────────────────┤
│ TIMELINE  0s      10       20       30       40       50       60       70       80      90              │
│ boss      ▏pull   ▒spikes 10–15▒    ▒spikes▒         ▒▒storm 45–50▒▒██ storm 20 s ██   ▒spikes▒          │
│ stages    countdown│pull│ normal ───────────────────────│soon│ storm ───────────│ normal ──              │
│           ◄────────────────────────────── ▼ scrub ──────────────────────────────────────────►            │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Placing.**
- Drag a slot's chip onto the map: a fixed spot. Hold Alt: relative to the boss, with snap sectors
  (front, back, left, right) and rings (inside his model, melee, 30 yd). The inspector shows
  "4.6 yd behind him", never raw numbers unless opened.
- Named spots ("Right bait") are objects of their own: drag once, every stage that uses it follows.
- `U` then click a unit or slot: attach ("on the nearest Ice Tomb", "with the main tank").
- `P`: click waypoints, double-click ends: a path; a loop closes it (kiting).
- `Z`: drag a circle or click a polygon: a zone to soak or avoid.
- Group slots show a formation handle: stack, spread (drag the radius), arc, numbered positions.
- "Use my position" stays (fly there as spectator) [V exists].
- **Record me**: play a slot in a sandbox run; the tool turns the walked route into places and
  paths per stage (simplified) for the owner to accept. Showing instead of describing.

**Mechanics without code.** Every rule is one sentence built from dropdowns fed by the boss sheet:

```
 When [Bone Storm ▾] [is on the boss ▾]  and  [the boss ▾] [is charging at me, closer than ▾] [10] yd
 →  [Bait ▾]  [casts ▾] [Disengage ▾]  [away from the boss ▾]     only in [Heroic ▾]
```

The "plan in words" under each phase exists today [V]; it becomes the editing surface, in both
directions.

**Timeline and preview.** The lanes show the boss's abilities on his stock timers (as ranges) and
the stages that follow from the conditions. Scrubbing shows every slot's ghost at that moment and
arrows between stages with the walking time at run speed. The preview feeds live **checks**:
slot without an order, spot off the floor (`groundAt` exists [V]), healer out of range of a tank,
melee outside his reach, more debuffed players than positions, "needs 6.1 s, lead is 5 s".

**Run mode.**

```
│ ▶ Start from [Before Bone Storm ▾]  [10 HC ▾]  seed 7  │ ⏸ pause  ⏭ step  ½×  │ boss: [no damage] [cast Bone Storm now] │
│ CHECKS  ✓ boss on spot  ✓ stack holds 97 %  ✗ first charge went to Zalnatol, expected Bait (t 52)                    │
```

Click any bot, on the 2D map or in 3D:

```
┌ Ocnan · hunter · slot Bait · stage "Storm, 1st charge HC" (since 51.2 s) ┐
│ move    go to Right bait (3 yd)            ← stage order                 │
│         ↳ overridden 53.4–54.1 s by reflex: Coldflame 2.8 yd away        │
│ cast    Disengage when he charges < 10 yd  ← mechanic "Disengage…"       │
│         ↳ done 54.9 s at 9.1 yd, result OK                               │
│ target  boss                               ← body (no order)             │
│ body    last action: steady shot, 0.4 s ago                              │
│ [Open this rule]  [Move this spot]                                       │
└──────────────────────────────────────────────────────────────────────────┘
```

While paused or live, dragging a spot edits the plan; it reloads in 1 s [V] and the run continues.

**Review mode.** The list of runs (date, plan version, start, checks passed). A run opens as a
replay on the same map and timeline, with markers for events and failed checks; clicking a marker
jumps there, clicking a bot shows the same why-card from the logged decisions. Two runs can be
laid over each other. From any moment: "make this a start point" and "make this a check".

**Checks (expectations)** are sentences too: "While [Normal], [Stack] is on its order at least
[95] % of the time", "No [Coldflame] damage on [Stack] outside Bone Storm", "Charge 1 goes to
[Bait]", "[Bone Spike] dies within [8] s". They run on the server in every run.

**Templates and copying.** A library of mechanic blocks ("tank swap at N stacks", "debuffed player
runs out", "pull with a countdown", "stack behind the boss"); copy a stage or mechanic to another
boss with a small dialog that rebinds names (their "Bone Storm" → our "?").

**Versions and diff.** Every save writes a numbered snapshot (`server/playbooks/<boss>/history/`);
versions can be named. The diff is in words and on the map ("Off tank, Before Bone Storm: lead
5 s → 7 s"; old spot as a ghost). Every run records the plan's version, so a report always belongs
to a plan. Git commits stay the owner's call.

**Sharing and tips.** A link opens a read-only **briefing** for one role: the animated preview
filtered to that slot, its orders in words, the owner's notes, the sources. The start page takes
the same link ("play this as off tank"). Tips per role are the order notes, shown in the game at
the moment the order becomes active, plus one free text per role.

**Spectator camera.** Free flight (exists [V]), zoom to 50 yd (exists [V]), top-down lock, follow a
slot or the boss, saved views per boss, and overlays in 3D (spots as ground rings, paths, zones).

### 4.3 The start page

```
┌ Training ──────────────────────────────────────────────────────────┐
│ Boss   [Lord Marrowgar ▾]      Plan  [Rising Gods stack v14 ▾]     │
│ Mode   (•) Play  ( ) Watch     Size  [10 ▾]  [Normal | Heroic]     │
│ Slot   [Off tank ▾]            Start [Before Bone Storm ▾]         │
│ Help   [full | hints | none]   Safe mode ☑  Auto-revive ☑          │
│                     [ Start ]         [ Edit tactics ]             │
└────────────────────────────────────────────────────────────────────┘
```

---

## 5. Verification and logging

**One run, one file.** The module writes `runs/<id>.jsonl` (a mounted folder) instead of lines in
the server log [V today]:

- header: plan version and hash, boss sheet version, variant, start, seed, roster with slots;
- `event`: everything from the bus;
- `tick` at 4 Hz: positions, health, moving, target (enough for a smooth replay);
- `decision`: every change of an actor's order, with the rule and what it suppressed;
- `check`: each expectation's result with the time span of a failure;
- `anomaly`.

**Anomaly kinds are generic**, none names a boss: `off-order` (away from a place beyond tolerance
for 2 s while settled), `late` (missed a "be there by"), `restless` (moving share above the limit),
`unplanned-move` (position changed with no move order: a leak in default-deny), `no-order`,
`idle-body` (no action for 3 s in combat), `wrong-target`, `hazard-hit`, `threat-lost` (the boss's
victim is not the assigned tank), `boss-off-spot`, `stage-flicker`, `plan-error`, `death`.

**How the owner sees it:** the checks bar live; the run report (checks, anomalies by kind and bot,
moving share per stage, compared with the last run of the same scenario); the timeline with
markers.

**Regressions.** `node tools/training-check.ts <boss>` plays every start × variant of a plan with
bots only, twice, and compares checks and key numbers with a stored baseline. It runs after every
change to the module, the patch or a playbook (the AGENTS.md rule, made a command). The director's
pure logic (latching, arbitration, anchors, conditions) lives in headers without core types and
gets native unit tests in the builder.

---

## 6. Architecture and migration

### 6.1 Server

`server/mod-wotlk-training/src/`:

| File | Job |
| --- | --- |
| `Events.*` | Hooks into facts: `AllSpellScript::OnSpellPrepare/OnSpellCast/OnSpellCastCancel`, `UnitScript::OnAuraApply/OnAuraRemove/OnUnitDeath/OnDamage`, `AllCreatureScript::OnCreatureAddWorld/RemoveWorld` (all exist [V]); polled: boss timers, health, movement |
| `BossSheet.*`, `Playbook.*` | Models, loader, validation, v2 → v3 upgrade |
| `Conditions.*`, `Anchors.*` | Pure logic, unit-tested |
| `Director.*` | Tick, stages, assignment, arbitration, realism filter |
| `Orders.*`, `Capabilities.*` | Executors for 2.3 |
| `BossControl.*` | Works on the **stock** boss AI: timers, start recipes, idle between runs |
| `RunLog.*`, `Session.*`, `Commands.*` | Log file, raid building and starts, `.wt` commands |

**Stock boss scripts instead of the AI copy.** Two generic pieces replace `TrainingMarrowgarAI`
(380 lines per boss today [V]):

- A core patch of a few lines: `virtual EventMap* CreatureAI::GetEventMap()`, overridden in
  `BossAI` (both keep `events` protected; `BossAI` has its own member [V]). Ten of ICC's twelve
  bosses derive from `BossAI`; the two princes need a one-line override [V].
- **The boss cannot die in training:** `UnitScript::OnDamage` clamps his health at 1 and the
  director ends the run as a kill. That removes loot, the DONE state (`BossAI::_JustDied` sets it
  [V]), the respawn handling and the encounter reset in one stroke, for every boss [I].

Heroic rules on a normal instance go away with the copy; heroic becomes the instance's real
difficulty (decision 2).

### 6.2 Browser and protocol

- `src/training/`: `Workspace` (map, timeline, inspector), `Preview` (geometry), `Replay`,
  `StartPage`, `Guidance` (in-world markers), shared `playbook.ts` types and validation.
- **Protocol: two channels.** The addon-whisper WTRAIN channel plus chat commands [V] is right for
  what belongs to the player's session (start, stop, guidance for that player) and wrong for the
  tool: chat lines are short, and plans and logs are files. So the **gateway gets a training
  API**: `GET/PUT /training/playbooks/…` (today a Vite dev-server endpoint, `/__playbook` [V], which
  does not exist in a built client), `GET /training/bosses/…`, `GET /training/runs[/id]`,
  `WS /training/live` (tails the running log: live ticks, decisions, checks; replaces the 5 s
  `slots` whisper [V]). The module needs no network code: it writes files, the gateway serves them.

### 6.3 The rebuild loop

Measured from `.pb-build/build-worldserver.log`: the compile layer took 109.6 s with every other
layer cached [V]. Each `docker build` configures CMake from nothing, replays the whole tree
through ccache (cache mount, limit 1000 MB [V]), links statically (`CSCRIPTS`/`CMODULES=static`
[V]) and installs; then the image is exported and the world server reloads its data.

Proposal: a **persistent builder container** from the Dockerfile's `build` stage, with `.pb-build`
mounted as source and a named volume as the Ninja build directory. A module change then compiles
one or two files and links: an estimated 20–40 s [I]. The world server container mounts the built
binaries from a volume instead of using a baked image; a new build is `ninja install` plus a
container restart. ccache goes to 5 GB. `MODULES=dynamic` exists as an option but this core has no
script hot-swap [V], so it gains nothing. The remaining cost is the server's start-up load [I, to
measure].

### 6.4 Stages

Each ships and is checked live with the monitor against the numbers in NIGHT-REPORT.

| # | Stage | Result |
| --- | --- | --- |
| 0 | Fast build loop | Server change to running server in about a minute |
| 0b | Simulator spike (§9.5) | Numbers, no product: tick cost of a ten-bot fight, and one fight under an accelerated clock |
| 1 | The director | One brain per run; latched stages; frame latch; decisions logged with reasons. Playbook stays v2 |
| 2 | Event bus, boss sheet, stock boss AI | `TriggerHolds` and the AI copy deleted; conditions are generic; run log as a file. **A run no longer assumes the owner's character:** all state per run, the plan per run, commands usable by a conductor |
| 2b | Simulator server (§9) | A second world server process with its own characters database, the stepped clock, a headless conductor; `tools/training-test.ts` runs a scenario without the owner in the game, faster than real time |
| 3 | Playbook v3 | Mechanics, dynamic slots, anchors, the order kinds, steps; Marrowgar in v3; Lady Deathwhisper as the proof (kill order, interrupts, dispels, a tank swap) |
| 4 | Gateway API and the workspace, Plan mode | Sentences, drawing, timeline preview, checks while editing, versions; the **Test** button and live view of a simulator run |
| 5 | Review mode | Replay, why-cards, expectations, run report, `training-check`; **batches** on the simulator with statistics, ghosts, calibration against real-time runs |
| 6 | Start page and guidance | Boss, plan, slot, start; in-world markers; briefing links |
| 7 | Sandbox controls | Pause, step and slow on the same clock (§9.3); "cast now"; scripted faults; several humans; more simulator processes in parallel |

### 6.5 Stage 1 in detail

**Goal:** move the thinking from "every bot, every AI update, no memory" to "one director, latched,
explained", with no change to the playbook format or the editor. Behaviour changes only where it
was wrong (flicker, swinging far spots, recomputation).

**New files** in `server/mod-wotlk-training/src/`:

- `DirectorLogic.h` (no core includes; testable): `StageLatch` (first match + hold rule),
  `FrameLatch` (tank-frame angle with the 20° / 1 s rule), `SpotLatch` (re-issue only beyond the
  tolerance).
- `Director.h/.cpp`:
  - `struct ActorPlan { slot, stage, mode, spot, leash, react, reactDistance, why, suppressedBy, since }`
  - `struct RunState { stage, stageSince, frame, Assignment, std::map<ObjectGuid, ActorPlan> plans, stayAt, hold… }`
    replaces the file-level maps `stayAt`, `holdAt`, `holdEnded`, `holdBegan` [V].
  - `void Director::Tick(Session&, Creature* boss, uint32 diff)`, every 200 ms.
  - `ActorPlan const* Director::PlanOf(Player*)`: the lookup.

**Changes in `MarrowgarTraining.cpp`:**

- A new `AllMapScript` with `OnMapUpdate` calls `Director::Tick` for a session's map. `MonitorRun`
  moves from the world script into the tick (every fifth), so nothing reads plans across threads.
- `ActivePhase` goes through `StageLatch`. Edge triggers (`storm-cast`, `storm`, `storm-first`,
  `countdown`) switch at once; the others need two ticks and the old stage 1 s.
- `Assign` runs at `StartCountdown` and when the roster changes, not inside every `PlanFor` [V].
- `PlanFor`'s body becomes `Director::Compute(member)`; `Facing(boss)` is read through
  `FrameLatch`; the result passes `SpotLatch`. Each path fills `why` ("stage normal → slot stack →
  boss 4.6 yd 180°", "hold: boss 14 yd off his spot", "leash widened: Coldflame 3 yd from spot").
- `InstallBotHooks`' `place`, `ReactToCharge`, `PlaceForStart`, `BeginWhenReady`, `TellSlots` read
  `PlanOf` instead of calling `PlanFor`.
- Log: `mgt-decision {t, who, slot, stage, mode, x, y, why, over}` whenever a plan changes;
  `mgt-stage {t, from, to}`; new anomalies `stage-flicker`, `unplanned-move`, `restless`.
- Command `.mgt why <name>`: answers that bot's plan and reason as a WTRAIN whisper.

**Other files:** `tools/training-monitor.ts` prints the stage sequence with durations, plan changes
per bot and the new anomalies. `PlaybookEditor.ts`: a click on a live unit shows the `why` answer.
`BROWSER-TEXT.md` lists the new strings. The patch to mod-playerbots is unchanged.

**Verification:**

1. Native unit tests for the three latches (flicker input, a boss turning 5°/15°/40°, a spot
   drifting below and above the tolerance).
2. Live, ten bots, two runs each of pull NH, storm NH, storm HC, spikes, with the monitor:
   - the stage sequence equals today's (countdown, pull, normal, storm-soon, storm[-first], storm,
     normal) with zero `stage-flicker`;
   - storm order as before: NH charge 1 to the off tank, HC to the hunter with one Disengage near
     10 yd [V today];
   - hunter moving share when settled below 10 % (today about 50 % [V]);
   - `off-plan` for the hunter 0 (today 6 [V]); stack off-spot seconds not above today's 13–15;
   - zero `unplanned-move`;
   - every start still places everyone 0.0 yd off [V today];
   - `.mgt why` answers match what is seen.
3. Not verified by this stage, to be named in the report: heroic instance difficulty, 25 players, a
   human in a tank slot.

---

## 7. Open decisions for the owner

One at a time; my recommendation first.

1. **Boss scripts.** (a) AzerothCore's own boss scripts with a timer accessor and "cannot die in
   training"; (b) keep a copied AI per boss. **Recommend (a)**: no per-boss C++, and the boss is
   exactly the real one.
2. **Heroic.** (a) Real instance difficulty (10/25, normal/heroic) chosen on the start page;
   (b) keep "heroic rules on a normal instance". **Recommend (a)**; (b) cannot survive decision 1.
3. **Shape of a plan.** (a) Ordered stages plus mechanic rules, the timeline as a view; (b) a fixed
   timeline; (c) a free state chart. **Recommend (a)**: it keeps what you already use and adds the
   one missing piece.
4. **Bot mistakes.** (a) Precise bots with human timing, later scripted faults you switch on;
   (b) random sloppiness by skill level. **Recommend (a).**
5. **Sandbox.** (a) Geometric preview in the browser + real-engine runs with controls + replay,
   with pause/step last; (b) also build a browser combat simulation. **Recommend (a).**
6. **Two files per boss.** (a) A boss sheet I maintain from the server script, and your playbooks
   on top, several per boss; (b) one file as today. **Recommend (a).**
7. **The tool's place.** (a) A full-page workspace with the game view as a pane; (b) keep growing
   the side panel. **Recommend (a).**
8. **Protocol.** (a) A training API on the gateway for plans, runs and live data, WTRAIN only for
   in-game guidance; (b) everything over chat whispers. **Recommend (a).**
9. **Raid size.** (a) Language and tool handle 10 and 25 from v3 on; live work stays at 10 until
   Marrowgar is solid, then 25 is measured (25 bots' load is unknown); (b) switch to 25 now, as in
   your video. **Recommend (a).**
10. **The proof boss for v3.** (a) Lady Deathwhisper, next in the raid, exercising kill order,
    interrupts, dispels and a tank swap; (b) Sindragosa, the hardest first. **Recommend (a).**
11. **Guidance for trainees.** Ground rings, lines and order texts drawn by our client (not part of
    the original interface), with an assist level. (a) Yes; (b) text tips only. **Recommend (a).**
12. **Order of work.** (a) Stage 0 (fast builds) then stage 1 as detailed; (b) the editor first.
    **Recommend (a)**: the editor can only be as good as what the director can carry out and
    explain.

---

## 8. Decisions taken

1. **Boss scripts: AzerothCore's own** (owner, 20 Nov 2026: "Yes, stock scripts"). The copied
   `TrainingMarrowgarAI` goes; the stock AI gets a timer accessor (virtual, `BossAI` overrides it:
   it has its own `events`, `ScriptedCreature.h:585`), and the boss cannot die in training.
2. **Heroic: the instance's real difficulty** follows from 1 (the heroic rules lived in the copy).
   Heroic ICC is locked behind a normal Lich King kill in 3.3.5a; the start page's run gets the
   difficulty from the module, not from that unlock [I, to check in `access_requirement`].
3. **Shape of a plan: stages plus mechanic rules, with ordered steps** (owner: "ok klingt sinnvoll",
   after Fable's second opinion). A stage or mechanic may hold a short ordered list of steps, each
   with an "until" (an event, a time, "everyone arrived"); a slot not named in a step keeps its
   order from the step before. A stage may say "only after stage X" for transitions that depend on
   history (the Lich King's two Remorseless Winters). No free graph, no absolute-time timeline: the
   timeline is a view. Marrowgar's heroic storm becomes one stage with two steps (first charge;
   tanks bait), and the pull one stage with steps (countdown, walk, taunt). Steps come with
   playbook v3 (migration stage 3); stage 1 is unaffected.

---

## 9. Simulator: headless and faster than real time

Owner, 20 Nov 2026: tests must run without the owner in the game and faster than real time; server
changes are allowed. This replaces what §4.1 said about speed ("slow motion only") and the part of
stage 7 that dealt with time.

In one paragraph: a **second world server process** (the same image, its own realm and characters
database) is the simulator. A **headless conductor** in the gateway logs a hidden game-master
character into it and runs the test exactly as the owner's "Watch" does today. The simulator's
clock is **stepped**: every world loop advances game time by a fixed step and does not wait, so a
fight runs as fast as the CPU allows while every timer in it stays consistent. The live server is
not touched, and the owner can play on it while tests run.

### 9.1 Headless tests

**What ties a run to a human today [V].** A session holds one trainee GUID per instance; `OwnerOf`
needs that trainee online, on the bot's map and in its group; every `.mgt` command reads the chat
sender's player; the bots are added to the sender's `PlayerbotMgr` (`addclass`), and the module
talks to them "as the master" (`HandleCommand(…, master)`, `init=epic`, `summon`).

**The three ways to have no human:**

| | How | Verdict |
| --- | --- | --- |
| Gateway conductor | A real account, logged in by a headless client inside the gateway, as the invisible spectator | **Chosen** |
| Server-side owner without a client | A `WorldSession` with no socket, as playerbots makes for its bots (`new WorldSession(accountId, "", 0, nullptr, …)` [V]), without a `PlayerbotAI`, so that playerbots still counts it as a real player (`IsRealPlayer` is "has no PlayerbotAI" [V]) | Possible, but we would rebuild what playerbots does for its own sessions (login from the database, query callbacks, teleport acknowledgements [V `PlayerbotHolder::UpdateSessions`]) and own that code on every core update |
| Bots without any master | playerbots treats them as random bots (`HasGameClientMaster` false [V]); the module's commands and playerbots' own (`addclass`, `init`, `summon`) all need a master player [V] | Rejected |

Why the conductor: the server sees exactly the case that has been run live for days (a GM
spectator with ten bots, "Watch" [V]), so nothing new can go wrong on the server side. The client
side exists: `src/net` has the login, SRP and world session code, and `tests/live-login.test.ts`
runs it in Node [V the files; I have not read how far it goes past login].

**Specification.**

- `src/gateway/Conductor.ts`: logs in an account, picks its character, enters the world, answers
  what a client must answer (teleport acknowledgements, pings, time sync), sends chat lines, and
  reads the WTRAIN whispers. No rendering, no interface.
- Accounts `SIMCOND1…n`, GM level 3, one level-80 character each, existing only in the simulator's
  characters database.
- **The editor's Test button** calls the gateway: `POST /training/tests { plan, version, start,
  variant, speed, repeat }`. The gateway queues it, takes a free simulator, writes that plan
  version into the simulator's playbook folder, and has the conductor send what the panel sends
  today: raid (watch), go, speed, fight. `GET /training/tests/:id` gives the state;
  `WS /training/live?test=:id` streams the run log; `DELETE` sends stop.
- **Watching:** the editor map plays the stream (4 Hz of *game* time; at ×5 that is 20 lines a
  real second). It needs no game client. Afterwards the run is an ordinary replay. Watching in 3D
  is replay only, or a simulator held at a fixed ×1 or ×2 (§9.3).
- **Parallel runs: one run per simulator process**, several processes side by side (containers
  `sim1…simK`, each its own realm id, port and characters database). Reasons: the stepped clock is
  per process; the module's and playerbots' state is then isolated for free; a crash takes one run
  with it. `MapUpdate.Threads` stays 1 [V runtime config] (I did not check that playerbots is safe
  with several map threads). The host has 12 logical cores [V `nproc`; what Docker gets is not
  checked], so two to four simulators are realistic [I].
- **A golden roster.** Each simulator's characters database is restored before a batch from one
  template that already holds the conductor and a prepared raid (ten bots with spec and gear, later
  25). Runs then start from the same state, and "Build raid" is not paid per run. The world
  database is shared read-only and the auth database is shared [I: the world server writes neither
  during a fight]; the playerbots database is per simulator.
- `AddClassAccountPoolSize` is 10 today [V runtime config]; a 25-player roster needs 25.
- What stage 2 must deliver for this: no module state outside a run object, the plan loaded per run
  (today one global `playbook` [V]), and a run that names its conductor instead of "the trainee".

### 9.2 Every clock a fight depends on

Read in `.pb-build` (the core) and `modules/mod-playerbots`.

| What | Clock | Where [V unless marked] |
| --- | --- | --- |
| Boss timers | the map's diff | `EventMap::Update(diff)`, `_time += time` |
| Creatures, auras, periodic ticks, cast and channel time, swing timer, regen, movement paths | the map's diff | `Map::Update(t_diff, s_diff)` → `Player::Update` / `UpdateNonPlayerObjects` ([I] for each timer inside: I did not open every one) |
| Bot thinking cadence | the player's diff | `PlayerbotAI::UpdateAI(elapsed)` from `OnPlayerAfterUpdate(diff)`; `nextAICheckDelay`; `ReactDelay = 100`, `GlobalCooldown = 500` in the runtime config |
| Player spell and item cooldowns | **global ms clock** | set with `GameTime::GetGameTimeMS()`, read with `getMSTime()` (`Player.cpp:16765–16777`) |
| Global cooldown | **global ms clock** | `CharmInfo.cpp:400, 421` |
| Creature spell cooldowns, school lockouts | **global ms clock** | `Creature.cpp:2976–3091` |
| Leash and evade, respawn, corpse | **global second clock** | `GameTime::GetGameTime()`, `Creature.cpp:2715, 2739` and others |
| Proc cooldowns (trinkets, talents) | **`steady_clock::now()` directly** | `Unit.cpp:12533`, `SpellAuras.cpp:2238`, `Player.cpp:12036`, `spell_paladin.cpp:1888` |
| `TaskScheduler` | the diff when `Update(diff)` is used; `steady_clock` in the no-argument form | three callers of the no-argument form, none in a raid (`Battlefield`, `boss_jeklik`, `zone_howling_fjord`) |
| `GameTime::*` (282 reads of seconds and 68 of ms in the game library, 80 in scripts) | a cache, refreshed once per world loop from the real clocks | `GameTime::UpdateGameTimers()`, called from `World::Update` |
| mod-playerbots | `getMSTime()` 181 times, `time(nullptr)` 123 times, `std::chrono` 6 times | e.g. `MovementActions.cpp` (12 and 9), `PlayerbotAI.cpp` (4 and 13); `LastSpellCastValue` and `LastMovementValue` hold `time_t` and ms stamps; `ICCActions_LK.cpp` (8) |
| World loop | real elapsed time, sleeps at least 1 ms | `Main.cpp` `WorldUpdateLoop`; `MinWorldUpdateTime = 1`, `MapUpdateInterval = 10` |

Two findings decide the design:

1. **Scaling one map's diff is not enough.** Cooldowns, the global cooldown, creature cooldowns,
   procs, leash timers and much of playerbots read a process-wide clock. With only the diff scaled
   by 4, bots would cast a quarter as often per game second while the boss hits at full rate.
2. **Nearly every process-wide read goes through three small functions** in
   `src/common/Utilities/Timer.h`: `getMSTime()`, `GetTimeMS()`, `GetEpochTime()`. `GameTime` is
   filled from them. The exceptions are the direct `steady_clock` reads above (a handful) and
   playerbots' `time(nullptr)`.

### 9.3 Three approaches

**(A) A simulation clock per map, patched through the core and playerbots.** Every site in the
table that reads a global clock would take the map's clock instead: several hundred lines across
the core and the module, all of which conflict with upstream updates. Its one advantage is fast
runs inside the live server. Rejected: the largest effort for the least isolation.

**(B) A dedicated simulator process under libfaketime with a speed factor.** No source change:
the library intercepts `time`, `gettimeofday` and `clock_gettime`, so the world loop, `GameTime`,
`std::chrono` and playerbots' `time(nullptr)` all see one faster clock [I: from libfaketime's
documentation, not tried here].
- Consistent: everything inside the process.
- What can break [I]: timed waits on condition variables and the network library's timers, which
  compute deadlines on the fake clock but wait in real time (database worker threads, socket and
  keep-alive timers; not combat). The database server sees real time, which is harmless.
- The weak point: the factor is fixed and the CPU is not. At ×8 a loop that takes 10 ms of real
  time hands the game 80 ms steps, and under load the steps grow. Fidelity changes with the
  machine's load, silently.
- Effort: hours. Good as an experiment, not as the foundation.

**(C) A dedicated simulator process with a stepped virtual clock in the source. Chosen.**
- `Timer.h`'s three functions return a virtual clock when `Sim.Enable = 1`.
- The world loop does not measure time in that mode: each iteration adds a fixed **step**
  (default 50 ms, to be calibrated) to the virtual clock, calls `World::Update(step)`, and does not
  sleep. A speed cap ("at most ×2") is a sleep; no cap is "as fast as the CPU allows".
- `MapMgr::Update` waits for its map workers before it returns (`m_updater.wait()` [V]), so a step
  is complete before the next begins.
- The leaks are closed one by one:
  - the four direct `steady_clock` reads for procs take the virtual clock;
  - `GameTime::UpdateGameTimers`' two direct reads likewise;
  - playerbots' 123 `time(nullptr)` calls are redirected at link time (the linker's `--wrap=time`,
    one line in the build, no edit of the module) [I: a standard linker feature; the binary is
    linked statically [V]];
  - playerbots' six `std::chrono` reads are reviewed by hand.
- The same binary serves the live server (`Sim.Enable = 0`, nothing changes) and the simulator.
  The core patch is about 60 lines in five files [I].

**The property that makes (C) right: speed is not a fidelity parameter; the step is.** A run with
50 ms steps computes the same thing whether the machine plays it at ×2 or ×9. Only the step size
changes what happens, and a 50 ms step is an ordinary live tick: the live server's own loop
measured a mean of 4–6 ms, a 95th percentile of 14–26 ms and peaks over 100 ms [V
`server/runtime/logs/Server.log`, five summaries of 500 loops each]. Bots think every 100 ms
anyway [V `ReactDelay`].

What is still not stepped, and why that is acceptable:
- **Database callbacks** arrive in real time, so they land a few steps "later" in game time. In a
  fight the server only writes [I]; logins and raid building are done at ×1 before the run.
- **The conductor's packets** likewise; it only sends commands.
- **The socket ping check** reads the real clock directly [V `WorldSocket.cpp:750`], which is
  correct: it guards a real connection. `SocketTimeOutTime` (900 s [V]) counts game time [I], so
  the simulator's config raises it.
- **The epoch runs ahead.** Game seconds also drive saved cooldowns, instance resets and daily
  events; after an hour at ×5 the simulator's "now" is four hours ahead. That is why it has its own
  characters database, restored from the golden roster, and why speed is a **runtime setting that
  the run itself turns on and off**: `.wt speed <step> [cap]` at the start of a fight, back to real
  time at its stop.

**Pause, single step and slow motion** (§4.1, stage 7) fall out of the same clock: step 0, one
step on demand, or a cap below 1. They are no longer a separate map-diff patch, and they are
consistent for cooldowns too.

**Speed to expect.** It is CPU bound, and I can only bound it from what is logged. The live loop's
mean of 4–6 ms includes its 1 ms sleeps and the loops without a map update (maps update every
10 ms [V]); the log does not say whether a fight was running in those samples. If one 50 ms step of
a ten-bot fight costs 8–15 ms of one core, the factor is **×3 to ×6 per simulator** [I]; a 25-bot
raid perhaps half of that [I]. With three simulators in parallel a batch moves at ×10 to ×18 in
total. A 30 s scenario ("before Bone Storm" to the end of the storm) would take 5–10 s. The real
number is the first thing to measure (§9.5). If a step costs more than its own length, the place
to look is the cost of playerbots' triggers, not the clock.

### 9.4 How the owner experiences it

```
┌ Plan: Rising Gods stack v15 (unsaved changes are tested as they are) ──────────────────────────┐
│ [▶ Test]  from [Before Bone Storm ▾]  [10 HC ▾]   speed [max ▾]   runs [1 ▾]      sim: 2 free  │
├────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Test #212  ● running  game time 0:41 of ~1:15   ×4.6            [watch live] [stop]            │
│ checks  ✓ boss on spot   ✓ stack holds 98 %   … first charge (waiting for the storm)           │
├────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Batch #31  20 runs  ■■■■■■■■■■■■□□□□□□□□ 12/20   3 simulators   about 2 min left               │
│ first charge → Bait      12/12                                                                 │
│ stack holds ≥ 95 %       11/12   ✗ run 7 (open replay)                                         │
│ Coldflame on the stack    0 hits in 10 runs, 2 hits in run 4, 1 in run 7                       │
│ boss off his spot         median 3.1 yd, worst 9.4 yd                                          │
│ calibrated: yes (step 50 ms, checked against real time on 20 Nov, build 4f1c)                  │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Test** plays one run. "Watch live" shows it on the editor's map at the simulator's speed, with
  the checks filling in; when it ends it is in the run list as a replay at any speed.
- **Runs: N** is a batch. The answer to random boss targeting is not a prediction but a count:
  "charge 1 went to the bait in 19 of 20".
- **Overnight:** `node tools/training-check.ts --sim --runs 50` over every start and variant of a
  plan; the morning shows what changed against the last batch.
- The owner's own play and "Watch" in 3D stay on the live server, in real time.

**Keeping fast results trustworthy.**
1. The same director, the same checks, the same log format. A simulator run is marked in its
   header (`sim: step 50 ms, measured ×4.6`) and wherever it is listed.
2. **Calibration** is a standing test: one scenario, N runs with the ordinary unstepped loop at
   real time and N runs stepped at full speed. Compared: check pass rates, the time of the first
   Bone Storm, the boss's health per minute, healing done, moving share, deaths, the charge
   targets. It runs after every server build and every change of the step. If the two differ by
   more than runs of the same kind differ among themselves, the editor shows "simulator not
   calibrated" on every fast result until it is fixed.
3. The step size is chosen by that comparison (25, 50 or 100 ms), once, and recorded.
4. A plan the owner is about to rely on gets one real-time run on the live server before it counts
   as checked. The simulator finds problems fast; the live server confirms.

**Risks.**
- A step costs more CPU than assumed and the gain is small (measured first, §9.5).
- A real-clock read I did not find changes behaviour at speed (calibration is the net for that).
- playerbots under a redirected `time()` misbehaves somewhere outside a fight.
- Two servers to keep alike: one image and one build cover the code; the golden roster has to be
  rebuilt when gear or specs change.
- Memory: each simulator loads its own maps and navigation data [I: a few GB each].

### 9.5 First concrete steps

**Faster than real time (stage 0b, a spike of about a day):**
1. Set `RecordUpdateTimeDiffInterval = 10000` and `MinRecordUpdateTimeDiff = 0` on the training
   server and play one ten-bot Marrowgar run. The log then gives the loop time *during a fight*
   (mean, median, percentiles [V the code prints them]). This alone says what speed to expect.
2. A throw-away container of the same image with libfaketime at ×4 and its own copy of the
   characters database; one run from "before Bone Storm" with the monitor. It answers cheaply
   whether a fight holds together under a fast clock and how its checks compare with real time.
3. Fix (C)'s step from those numbers and write the patch.

**Headless (the first step of stage 2b, possible before it):** `src/gateway/Conductor.ts` and
`tools/training-test.ts` against the **live** training server at real time: log Webzwei in from
Node with no browser, send `.mgt raid watch`, `.mgt go`, `.mgt fight storm`, follow the run log,
send `.mgt stop`, print the monitor's summary. That proves "a test without the owner in the game"
before any simulator exists, and it is the same conductor the simulator uses.

### 9.6 What the owner decides

1. **A second server process** for the simulator, with its own characters database, and two to
   four copies of it for batches (memory and disk on this machine). Recommend yes.
2. **The trust rule:** fast results count as checks once calibrated, and a plan is confirmed by one
   real-time run before it is relied on. Recommend as written.
3. **Order of work:** the spike (0b) now; the simulator (2b) right after stage 2 and before
   playbook v3, so that everything after it is developed with fast tests. Recommend yes.

**Direction under review (20 Nov 2026).** With the owner's new premises (friends online, up to 10 at
once, a very small server, fast tests, Rising Gods as the fidelity target, ICC and Ruby Sanctum),
Fable recommends an own lean engine as a protocol server instead of AzerothCore, with the native
3.3.5 client to play in. Owner's answers so far:

4. **No interim for friends on the AzerothCore test server** ("ich will das Ende zeigen").
5. **Preset characters first:** Blood Death Knight (tank), Fire Mage (ranged damage), Restoration
   Druid in Tree of Life (healer).
6. **In-game controls are visual, not chat:** no control may depend on typed commands; the in-game
   panel must look good.
7. **Browser only, with our own HUD** (owner, 20 Nov 2026: "Yes, own HUD"). The real FrameXML
   interface, the Lua VM and the glue screens retire to the `full-client` tag. The HUD (action
   bars, unit/raid/boss frames with click-casting, cast bars, auras, tooltips from Spell.dbc,
   combat text, raid warnings, timer bars from the boss sheet, keybindings, movable frames with
   presets such as default-WoW and ElvUI-like) is built over the client's world model, with the
   training overlays (rings, zones, ghosts, why-cards) in the 3D view. This replaces AGENTS.md's
   owner decision "the interface is the client's own XML/Lua"; AGENTS.md is rewritten once the
   remaining decisions are taken.
8. **Our own typed stream instead of the 3.3.5 protocol** (owner: "Yes, own stream"). One
   versioned format of snapshots plus events (unit appeared, moved along a path, cast started,
   aura applied, damage) between engine and client: in a browser worker for solo training, from a
   small Node server for multiplayer, as the run log and replay, and with snapshots plus replayed
   inputs for rewind. The engine keeps plain serialisable state, a seeded random source and fixed
   steps from day one. The packet code stays as an unmaintained adapter for looking at AzerothCore;
   comparison happens at the level of combat-log events and positions.
9. **Text** (owner: "Yes, like that"). Game text stays sourced in the selected locale: names and
   tooltips from the DBCs, standard terms from GlobalStrings.lua (read as data), boss yells from
   AzerothCore's locale tables. HUD and tool labels are our own, written in both enGB and deDE (not
   English only). A language switch rebuilds the HUD; enGB and deDE only, and an unset or unknown
   locale stays an error.
10. **Working method** (owner: "passt so"; logs will take a while). Behaviour is sourced by who
    owns it in WoW:
    - What the client does itself comes from **Wow.exe** by reverse engineering, as before:
      rendering, animation, the camera, the player's movement physics (running, jumping, falling,
      collision), tab targeting, the spell queue.
    - What the server decides comes from **AzerothCore's source**, cited by file and line:
      spell effects, auras, boss scripts, threat, ranges, timers.
    - **Rising Gods combat logs** override timers and damage per server profile once the owner
      records them. Until then AzerothCore is the only reference. Positions and ranges never come
      from logs.
    - The API ledger and `gaps` retire with FrameXML. "Done" means checked in the browser and
      against AzerothCore reference runs; the playbook's checks replace the ledger as the list of
      what must hold.
11. **Assets served pre-packed from our server** (owner: "Yes, from our server"; a shielded fan
    project, the owner's risk call). A packer records which files the client requests during a
    scripted tour of each encounter and builds per-boss bundles (WMOs, doodads, creatures, the
    preset characters and bot looks, the spell visuals and icons used, DBC rows as JSON), loaded
    lazily. Estimated 20–50 MB per boss, 100–300 MB in all [I, to measure]. Reading a user's own
    client folder stays possible if the stance changes.
12. **Multiplayer after the Marrowgar product** (owner: "Yes, later"). Until then each trainee
    plays alone with bots, the engine in their browser. Later a small Node server runs one engine
    per shared raid; players send inputs; pause, slow motion and rewind belong to the raid leader
    and apply to everyone. The stream and the engine are built for this from the start.
13. **The engine spike starts** (owner: "Yes, start the spike"). Two to three weeks; Marrowgar
    with all four abilities, the Blood Death Knight playable, nine bots following today's playbook
    through a TypeScript director, a minimal HUD, a headless runner. Go/no-go: identical log for the
    same seed; a 30 s scenario headless in under 0.3 s; a 10 s rewind; the 22.25 yd chase cut, the
    23 yd aggro and the charge and Coldflame targeting rules reproduced; storm timing and check
    results within the spread of AzerothCore runs; median fight frame time ≤ 16 ms on the owner's
    PC; the owner finds the Death Knight plausible to play. The AzerothCore-side stages pause; the
    AzerothCore training server stays running as the reference.
    *13 Dec 2026, the 0.3 s (owner: "Ja, Grenze anpassen"):* it was set when the bots were models and
    only the player cast through the runner; with the nine bot rotations 11 units do (9 players, 2
    pets). The limit now belongs to that count, which tests/engine-speed.perf.ts asserts, so a
    bigger raid is a new decision. Its new figure waits for a quiet measurement of the speed work
    (Fable: 500 ms if that work measures at or below about 420 ms); until then it stays 0.3 s.
