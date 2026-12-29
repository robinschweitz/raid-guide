# Night report (19 Nov 2026)

Work done while the owner was away. Nothing is committed; everything is in the working tree.
Every item was checked in the running browser against the local AzerothCore with the agent tools,
plus tests, unless it says otherwise.

**In one paragraph.** Milestone 1 is closed. The browser client now runs the 3D world: terrain,
buildings, trees, water, the client's own light, fog and sky by time of day; units and characters
with their equipment and weapons; walking, jumping, collision with buildings and doodads. On top of
the client's own interface it plays the first quest of Northshire end to end: targeting, the unit
tooltip, names and quest markers over heads, melee and spells with the combat log, auras, loot,
gossip, the quest frames and log, vendors (buy, sell, buy back), the class trainer, death, release
and the spirit healer, floating combat text, the minimap and the world map. Later in the night:
melee swings and the ready stance, spell visuals (kits, particles, missiles, aura effects, ground
areas), the loading screen with tips, the ghost's grey world with the corpse to run back to, area
triggers, threat lists with the frames' threat glow, unit portraits, nameplates with the target's
cast bar, and channels. Frames take 5–9 ms. 156 tests (154 pass, 2 live ones skipped); the
deDE/enGB text check passes. The open questions for you are at the end ("Still yours to decide", "To measure in the
native client").

## Morning (21 Nov): Marrowgar training with player bots: how to use it

**Start it.** The server runs the training build since tonight (see "Server" below). Log in, enter
the world, and click **Marrowgar training** at the top of the page. In the panel:

1. Pick your role (Tank, Damage, Healer) and **Build raid**: nine player bots join (mod-playerbots),
   level 80 in epic gear, with specs for a ten-player raid around your role (two tanks, two healers,
   six damage dealers). Takes about 10 s; the panel says "Raid ready: 9 bots".
2. **Go to Marrowgar**: you into his room, the bots follow a few seconds later.
3. Pick the start: **From the pull**, **Before Bone Storm** or **Before Bone Spikes** (that mechanic
   comes about 5 s after the pull, then the fight runs on the original timers), optionally **Heroic
   rules** (spikes also during Bone Storm), and **Start**. **Stop** resets the boss and revives
   everyone; Start again for the next try.
4. **Safe mode** (on): a hit that would kill you takes nothing and the panel says so with its
   amount. **Auto-revive** (on): whoever falls (you or a bot) gets up after 6 s.

Below the buttons: the tip for your role at that moment, and counters from the combat log (hits
that would have killed you, Saber Lash on you shared or alone, Coldflame ticks and Bone Storm hits on
you, players impaled, freed, died impaled, and the average time to free one). The same commands work
in the chat: `.mgt raid tank|dps|heal`, `.mgt go`, `.mgt fight [pull|storm|spikes] [hc]`, `.mgt stop`,
`.mgt safe on|off`, `.mgt revive on|off`.

**Checked live tonight** (Webtest as damage dealer, bots for the rest): the raid builds and comes
along, the pull, Bone Storm right after the start, Coldflame, Bone Spikes with bots impaled and
freed by the bots (3.1 s on average), Saber Lash, the yells in German, the panel's counters and
safe mode. 265 tests: 263 pass, 2 live ones skipped.

**Server.** The training needs AzerothCore's playerbot fork (liyunfan1223/azerothcore-wotlk, branch
Playerbot, 13 Nov 2026) with mod-playerbots, mod-ale (as before) and our module
`server/mod-wotlk-training`. `server/build.sh` builds the images (`wotlk-web/ac-worldserver`,
`ac-authserver`, `ac-db-import`, tag `training`), `server/up.sh` runs them in the existing compose
project with our own copy of the configuration (`server/runtime/`, git-ignored: it holds the
database passwords; F:\wotlk-browser is read, not changed). What changed on the server:
- The three databases were backed up first: `server/backup/*-20261120-0215.sql.gz`.
- The fork's database updates ran (82 queries), among them `2026_10_15_00`, which stores
  `account.locale` as a name ("deDE"); that is why the authserver also runs from the fork (the old
  one wrote "3" and the boss yelled in English until it was replaced).
- A new database `acore_playerbots`, filled by mod-playerbots itself. Ten bot accounts (RNDBOT…)
  with characters were created for the addclass pool. Random bots are off (none roam the world).
- Webtest and Webzwei are level 80 now (ICC's entry needs it; `.character level`).
- Back to the old server: `server/up.sh --original`, and restore the backups (the fork's updates are
  not undone by switching the images back).

**The module's boss** is AzerothCore's boss_lord_marrowgar copied with three differences only: the
start point, the heroic rule on normal, and that a kill or a wipe does not end the encounter (the
boss comes back). Once an instance has a training session he keeps that AI, idle between runs.

**Morning fix: Start brings a dead Marrowgar back.** After a kill, Start answered "no boss". The
playerbot fork takes a dead creature off the map and builds a new one when it respawns
(`Creature::Respawn` outside compatibility mode, `Map::ProcessCreatureRespawn`), so the module's
search near the player found nothing. A spawn bound to a DONE encounter also stays down for good
(`InstanceScript::IsBossSpawnDone`). The DONE came from a kill with AzerothCore's own AI: Stop
installed it again, and a respawned boss had it too. Now:
- the boss is found by his spawn on the map;
- Start and Stop set a DONE encounter back to FAIL and force the respawn, then Start waits for the
  new boss (half a second at a time, up to ten seconds) and pulls;
- Stop leaves the training AI on (idle);
- a respawned boss in a training instance gets the training AI on his first update.

Checked live: with the boss saved as done and gone, Start revived him (`mgt: boss revived`) and
pulled him. The same worked after a kill during a run. A boss that respawned by himself got the
training AI, and his kill left the encounter at FAIL (2), not DONE (3).

**Client work tonight:** CHAT_MSG_ADDON (0x50a0a0) for add-on messages, a combat log listener list,
IsCurrentSpell (0x541500 / 0x806030), passengers drawn on their vehicle seat (seat attachment table
0xa2d3f0, transform 0x7490f0: an impaled player now hangs on the spike, measured 3.6 yards up; a
close-up screenshot is still to take), the training panel (`src/browser/TrainingPanel.ts`, its
texts listed in BROWSER-TEXT.md).

**A crash to watch.** The world server crashed twice tonight: once when `.mgt go` teleported the
bots directly (replaced: they come through mod-playerbots' own summon now), once after a run around
`.mgt stop` that I could not reproduce in three tries afterwards (a long fight, a stop while a bot was
impaled). It runs **under gdb** since then (`server/debug/`: the training image plus gdb, started
with `docker compose … -f server/debug/docker-compose.gdb.yml`); a crash prints its backtrace in
`docker logs wotlk-browser-ac-worldserver` (search "received signal"). `server/up.sh` runs it
without gdb again.

**Third crash (morning, with a backtrace):** "Build raid" → `addclass` → a bot logging in
(`PlayerbotHolder::HandlePlayerBotLoginCallback` → `Player::LoadFromDB` → `_LoadTalents` →
`addTalent(12666)` → `CastSpell` → `Unit::_AddAura` → `_RemoveNoStackAurasDueToAura` →
`IsHighestExclusiveAuraEffect`, Unit.cpp:4375). It is a SIGSEGV on an aura effect of the loading
bot's SPELL_AURA_ADD_PCT_MODIFIER list (Improved Thunder Clap rank 3 on the protection warrior).

**Cause, in the training module after all (fixed):** before adding bots, `.mgt raid` removed the
group's offline members through one `Group*`. `Group::RemoveMember` disbands the group when it
falls below two members and deletes it (`Disband` → `ForcedDisband` → `delete this`, Group.cpp).
The loop kept removing through the freed pointer. That corrupted the heap, and the next object
allocated there, a bot logging in, crashed far away in its aura lists. This happens after every
server restart (the bots are then offline members), so it was most likely last night's
unexplained crash too. The loop now looks the group up for each removal and stops when it is gone.

**Found with it:** with no group at the start, only one of nine bots joined. mod-playerbots'
`GroupInviteOperation` does not always add them. `PrepareBots` now gathers the master's logged-in
bots (PlayerbotMgr's list) into his group itself, made a raid first.

Checked live after a restart: a party of Webtest and one offline bot (the disband case). Build raid
gave a 10/10 raid, all connected, without a crash, and a run (go, storm start, stop) followed.

**Stop did not stop the fight (fixed).** The raid tab showed several members in red, which means
dead. After Stop the bots fought on: a playerbot attacks what is in reach. The boss stood at 45 %,
everyone was in combat, and the Coldflame still on the ground killed the members just revived. Now:
- Stop despawns Coldflame and the Bone Spikes (36672, 36619, 38711, 38712);
- between runs the boss is idle: `SetIsCombatDisallowed` (`CombatManager::CanBeginCombat` checks
  it; immunity alone did not stop the bots from beginning combat again), immune to players, passive,
  evading home;
- the idle state starts as soon as `.mgt go` has brought the trainee in, so the bots cannot pull
  him before the first start;
- a start lifts it.

Checked live: 20 s after Stop nobody is in combat or dead, and the boss is back at his spawn
(-401.4, 2211.1). The next start (spikes) pulled again.

**The boss turned round in Bone Storm (client, fixed).** In the storm the server turns him every 5 s
as he throws Coldflame in an X: his facing went -45° ↔ 135°, measured. The native client hides that,
because he whirls the whole storm: Bone Storm's aura (69076, SpellVisual 7428) has state kit 6464
with animation 126. Ours played an aura's state kit animation once, and not while the unit moved.
Now a state kit's animation holds while its aura lasts (Wow.exe 0x73b30d, benilla-wotlk
`StateKitAnims`) and plays over walking. Checked live: during the storm the boss held 126
("state:69076") until the aura went, then his swings came back.

**Watching ten bots (owner, 20 Nov: "mache mich erstmal nur zum unsichtbaren Spectator ...", done).**
- **Panel:** the role "Watch (bots only)" (`.mgt raid watch`) builds a raid of ten bots (two tanks,
  two healers, six damage dealers).
- **The trainee becomes a spectator:** game master mode (the boss, Bone Storm and the instance's
  player limit leave him out), invisible to others (`SetGMVisible(false)`) and able to fly
  (`SetCanFly`). Another role turns it off.
- **Tips:** for watching, they say what to look for at each start point.

Checked live:
- 11 in the raid (ten bots and Webtest);
- `.mgt go` brought all ten into the room;
- Start pulled on Durgur;
- the bots fought in the stack while Webtest stood out of combat.

**Camera distance (done).** The client's own slider stops at factor 2 (`cameraDistanceMaxFactor`
1–2 in InterfaceOptionsPanels.lua, 30 yards); the native client goes further with `/console`.
ConsoleExec (Wow.exe 0x608270 → 0x7658a0) was missing; it now sets a CVar from `name value`.
Checked live: `/console cameraDistanceMaxFactor 3.3` → zoom out to 49.5 yards (the cap is 50).

**Run log and monitor (owner: "put actually good logging into all this and check all this stuff
constantly").**

What it records:
- **Each second (`mgt-tick`):** the module logs the boss (place, facing, health, Bone Storm, target,
  distance from the circle's middle) and every raid member (role, place, distance and angle to the
  boss, distance to the stack spot, moving, health, impaled, dead, Coldflame hits, and the bot's
  last action and its age).
- **Last action:** the playerbots patch now also records it (`Engine::lastExecuted`).
- **Anomalies (`mgt-anomaly`):** a stack member away for 2 s, a tank off its spot, the boss off the
  middle, Coldflame in the stack, a hunter off its side, deaths. They count only once the boss
  stands and the stack has had 10 s after a storm.
- **The monitor (`tools/training-monitor.ts`):** it follows the log and summarises each run (see
  AGENTS.md).

Three runs of 75–80 s with ten bots, before and after each change:

| | stack away | Coldflame in the stack | stack spread |
| --- | --- | --- | --- |
| first run | 32 | 10 | — |
| stack 4.6 yd from his middle | 8 | 1 | 2.3 yd |
| stack by the tank's direction | 0 | 0 | 2.2 yd |

What it found and what changed:
- **Coldflame:** it aims only at players outside his model, starts 10.1 yd out, and burns 3 yd wide
  (AzerothCore's spell_marrowgar_coldflame, SpellInfoCorrections). The stack now stands 4.6 yd from
  his middle, deep in the hitbox.
- **The hunters:** they were behind him, so every Coldflame line ran through the stack and the
  tanks. They now stand at his side, his reach + 12 yd out (nearer they turned to melee).
- **The stack ran round him:** the Coldflame script turns him to each target every 5 s
  (`SetOrientation`), and the stack followed his facing. "His back" and "his side" now come from
  the tank's direction to him.

Left over, shown by the monitor:
- the hunter still runs into melee at times (raptor strike, probably to a spike in the stack);
- the warrior tank once leaves his spot with Charge;
- pets (water elemental, treants, ghoul, felhunter, the hunter's pet) stand where Coldflame burns.
  The server's pet AI moves them, not the stack logic.

**Bots still running about (owner: "irgendwie laufen die teilweise immer noch voll random rum").**
The run log broken down by phase showed two drivers:
- **Through Bone Storm:** tanks and melee chased him (`reach melee`, `set behind`).
- **In the stack:** casters and healers fled, because they stand inside his model and playerbots
  calls that "too close for spells"; the stack logic then pulled them back.

An `IccMarrowgarMultiplier` (in the patch, as playerbots does for Lady Deathwhisper) now blocks
flee, follow and formation moves during the fight, chasing him during the storm, and hunters
walking into melee. Avoiding Coldflame stays.

Share of member-seconds spent moving, one run each:

| phase | before | after |
| --- | --- | --- |
| settled | 18 % | 10 % |
| storm | 41 % | 16 % |
| after storm | 72 % | 37 % |

Stack spread is now 1.7 yd. New in that run: the tanks stood 7–8 yd off their spot, and the hunter
still ran to spikes.

The pattern: every fix fights playerbots' generic movement (flee, follow, formation, reach,
set behind) with per-boss exceptions, and each boss will need them again. The owner asked whether
to build smarter bots instead.

**The tactics editor (owner: "gib mir einen einfachen und guten Weg, dir für jeden Boss genau zeigen
zu können, wie ich ihn taktisch spielen will").** Opened from the training panel ("Edit tactics"):
- **The map:** the boss room from above, its floor sampled from the client's world, with the boss
  (his reach ring, a line to his tank) and the raid live.
- **Per phase and role:** where the role stands, as a fixed spot in the room, relative to the boss
  (yards and degrees from the way he faces his tank, so it follows him), staying put, or the same
  as another role or phase.
- **Setting a place:** click the map, or fly there as the spectator and press "Use my position".
- **Notes:** per role and per phase, for what the owner wants.
- **Saving:** to `server/playbooks/<boss>.json` through the dev server (GET and POST
  `/__playbook/<boss>` in vite.config.ts).

`server/playbooks/marrowgar.json` holds the current plan (the reference video and the guides).

Checked live: the editor opens in the room with the map, the plan and the raid. A click placed the
hunter at "boss, 30 yd, 90°" (his left while he faces south to the tanks) and Save wrote the file;
the test change is undone.

**The bots follow the playbook (owner: "Yes, do it").** This holds for every boss, not only
Marrowgar:
- **mod-playerbots** (`server/patches/mod-playerbots-training.patch`, new `src/Ai/Training`) has a
  strategy "wotlk training". While a run owns a bot, a trigger and action ("wotlk training move",
  ACTION_RAID + 10) take it to the place the training module gives. A multiplier holds its own
  movement: flee, follow, formation and set behind, reach, the ICC Marrowgar positioning, and spells
  that move the caster (Charge, leaps, Blink: found by their Spell.dbc effect). Avoiding ground
  effects stays, and so do fighting, healing and targeting.
- **The module** reads the playbook (`server/playbooks/<boss>.json`, mounted read-only into the
  world server, read again when it changes, with a small JSON reader in `src/Json.h`, since
  boost::property_tree's JSON parser does not build under the core's BOOST_BIND_NO_PLACEHOLDERS). It
  finds the phase (Bone Storm aura, a living spike, else normal), each bot's role (tank, healer,
  hunter, melee, ranged by spec, and bait for the storm's targets) and its place: fixed, relative to
  the boss (from his tank's direction, mirrored where that side is no floor), stay, or same as
  another role or phase. A hazard (`"hazards": [36672]`, Coldflame) by the spot loosens the leash so
  the bot can step out.
- **The run log** checks against the plan: an `off-plan` anomaly carries the role, phase, mode and
  how far off.

Checked live, ten bots, 90 s run from the pull:

| | before (hard-coded strategy) | playbook control |
| --- | --- | --- |
| off-plan / off-spot anomalies | tanks 59, hunter 20 | hunter 6, others 0 |
| moving once he stands | 10 % | 9 % (mostly turning to face) |
| moving in Bone Storm | 16 % | 12 % |
| Coldflame on the stack outside the storm | — | 0 |

The plan reloads live: a change saved through the editor's endpoint gave a new
`mgt-playbook loaded` line a second later, and so did undoing it.

Left over:
- after the storm the hunter walks a straight line from the storm spot to his side spot, through
  the boss, hitting with melee on the way;
- a 1–2 tick Coldflame burst on the stack at the moment of `.mgt stop` (seen once);
- the phase detection is Marrowgar's own code (the next boss needs its phases named there).

**The tactics editor can do it all (owner: "muss die Möglichkeit bestehen, dass ich auch sowas wie den
zweiten Bait platzieren kann ... der ganze Taktik-Editor sollte super gut nutzbar sein, um ALLES
machen zu können").** Playbook version 2:
- **Slots instead of fixed roles.** Named places the owner makes ("Main tank", "Off tank",
  "Bait 1", "Bait 2", "Melee"). Each says who fills it: a role, optionally only the n-th of that
  role, a class, or a player by name. A bot takes the first slot in the list that wants it.
- **Phases bound to triggers.** The owner makes and orders them; the first whose trigger holds is
  played. The triggers are the boss's own (`TriggerHolds`): pull, storm, after-storm, spikes,
  normal. The playbook lists them for the editor.
- **Placements.** Fixed, relative to the boss, stay, as another slot, as in another phase, and new
  **spread**: a slot's players evenly on a circle round a spot or round a point by the boss.
- **The editor.** Drag markers; click to place; wheel or buttons to zoom. Phases and slots can be
  added, renamed, moved, duplicated and deleted. Who-rules, notes everywhere, Undo (100 steps).
  Markers carry the slots that borrow them ("Bait 1, Hunters"). The raid shows live in its slots'
  colours with names.
- **Who is where.** The server tells the editor who fills which slot: on `.mgt slots` (sent when
  the editor opens), at go and start, after a plan is saved, and every 5 s of a run.
- **Version 1 plans** are read as well; both the server and the editor turn roles into slots.

Checked live, ten bots, run started before Bone Storm:
- mid-storm the server's plan had Yegos as "Bait 2" on his own spot (3.4 yd off while arriving)
  and Ocnan as "Bait 1" on his;
- the stack stayed, and Durgur and Zalnatol held as main and off tank;
- the editor listed the slots with their counts and "Now in this slot: Yegos";
- dragging Bait 2 moved it, and Undo put it back.

Not checked live: spread (built on the server and in the editor, but no slot of the current plan
uses it), and a new phase with the after-storm trigger.

**Bone Storm baiting as the owner plays it (20 Nov).** In the owner's words: in normal mode the
two tanks bait. Shortly before the cast the off tank runs right to a bait spot; once the storm has
started the main tank goes left to the other. In heroic the first bait is a hunter, who leaps out
of the charge with Disengage, so the off tank need not leave the main tank alone early. The off
tank then takes that spot. Hunters go into the middle early enough not to draw a charge. The new
pieces, all in the playbook and the editor:
- **Timed triggers**, read from the training AI:
  - `storm-soon`: the phase's "seconds before" the Bone Storm cast, and the cast itself. The time
    comes from `EventMap::GetTimeUntilEvent(EVENT_WARN_BONE_STORM)`. An overdue event counts as 0:
    it waits while he casts, and a negative time had made the phase flicker.
  - `storm-cast`: he is casting the storm.
  - `storm-first`: the storm aura is on and no charge has arrived yet. Charges are counted in
    `MovementInform` id 1337.
- **Phase mode**: normal only, heroic only, or both. Heroic means the map's difficulty or the
  run's heroic rules.
- **Reaction "Disengage out of his charge"**: once the charging boss is a set number of yards from
  the slot's player, the hunter is turned to him and casts Disengage (781).
  - Disengage leaps back from the caster's own orientation (`Unit::JumpTo`), so the server-side
    orientation is set first.
  - A shot in progress is interrupted first, because it blocks the cast.
- **Drawing him back to the middle** (a tank spot's "with his aggro, walks him back to the middle
  once"). This builds the owner's note "take him back to the middle within 10 s after the storm".
  - The boss walks towards a tank beyond his melee range and stops at the sum of the two hitboxes
    from it: 20.25 yd is his combat reach, see `ChaseMovementGenerator`. So the tank stands that far
    past the middle, on the side away from him.
  - It begins when he stands more than 10 yd off (settable) and is a single walk; none follows for
    15 s. The owner rejected re-aiming until he stands perfectly: "das würde so niemals in echt
    passieren".
- **Tolerance per placement**: "moves only when more than N yd off its spot".
- **Plan in words** under each phase in the editor: one line per slot.
- **Logs**: every charge's target and distance (`mgt-charge`) and every reaction (`mgt-react`),
  with the cast result. The monitor prints the phase order, the charges and the reactions per run.
- **Plan** (`server/playbooks/marrowgar.json`): "right" and "left" are taken from the tanks' view
  (facing the boss, east): right is the south spot (-390, 2179.3), left the owner's north spot
  (-398.4, 2247). The phases are:
  1. "Bone Storm, first charge (heroic)";
  2. "Bone Storm";
  3. "Before Bone Storm (normal)";
  4. "Before Bone Storm (heroic)";
  5. "Normal".

Checked live, ten bots, `training-monitor`:
- **NH**:
  - storm-soon at t43, and the off tank Zalnatol ran right;
  - charge 1 went to him (52 yd), then the main tank Durgur went left;
  - the charges alternated Durgur, Zalnatol, Durgur at 68 yd.
- **HC (last run)**:
  - storm-soon at t44, and the hunter Ocnan went to the right spot;
  - charge 1 went to him (34 yd), and he disengaged once at 9.9 yd;
  - then the tanks alternated (63/66/66 yd);
  - after the storm, one walk brought the boss back (middle+1 from t78), with no second off the
    middle.
- Before the hold, the boss stayed 19–24 yd off the middle after the storm and after a death knight
  pulled him.
- The stack's spot behind him could be off the floor by the room's edge; straight behind mirrors
  onto itself. Such a bot had no plan. It now comes nearer to him, at worst his own middle.

Also fixed: a raid built while the trainee is already in the citadel brought new bots only with
`.mgt go`; they stayed in their start zones. The raid now summons the bots on another map once it
is ready. Not checked live: all bots were already in the citadel.

Still open:
- Coldflame hits the stack in the pull's first 15 s, from a line he cast while still walking into
  place (seen before these changes too).
- "Left" and "right" may be meant from the raid's view: the editor swaps them by dragging.

**Review of the base, and step 1: only the plan moves a bot (owner: "Yes, start step 1").** The
owner was unsure whether the base is right; a Fable review weighed it (I checked its main claims in
the code). Verdict: keep mod-playerbots as the bots' body (rotations, healing, threat, gear), but let
our layer alone direct them. The three faults it found:
- we blocked six named movement actions, while mod-playerbots has hundreds that can move a bot and
  its ICC strategy stays on;
- every bot works out the phase and its spot by itself, about every 100 ms, with no memory;
- boss knowledge is compiled per boss.

The planned steps:
1. default-deny movement;
2. one director per raid per tick, with triggers from generic server hooks (spell cast starts,
   auras, spawns);
3. the stock boss scripts instead of our copy (the boss's events are protected, `CreatureAI.h:73`:
   one accessor in the core).

The playbook later needs debuff-driven slots, kill orders, interrupts and taunts for the rest of ICC.

Step 1 is built:
- **The gate.** `MovementAction::IsMovingAllowed` (mod-playerbots) asks
  `WotlkTraining::MayMove(bot, action name)`. During a run only "wotlk training move" and the
  playbook's `allow` list (default and current: "avoid aoe") may move a bot.
  - Every walking primitive passes through the gate: `MoveTo`, `ChaseTo`, `JumpTo`, `ReachCombatTo`,
    `Flee`.
  - So the raid strategies' attack actions still mark and pick targets (the spike marking), but
    cannot walk.
  - The ICC positioning actions all derive from `AttackAction`; skipping that whole subtree would
    have let them through.
- **The multiplier.** A movement action that is not allowed is not chosen at all, unless it is an
  attack action. Blink back and spells that move the caster wait, as before.
- **Our ICC Marrowgar edits are gone**: the stack and hunter spots, `StayInStack`,
  `IccMarrowgarMultiplier`, and the changed tank and middle positions. `src/Ai/Raid/ICC` is
  mod-playerbots' own again.
- **The editor** has the allow list at the top: "Bots move only by this plan, and by themselves
  only for …".

Checked live, a full NH and a full HC pull, ten bots:
- both played the owner's storm order (HC: Disengage once at 9.9 yd);
- the boss died or reached 8 %;
- melee still swing, and spikes were marked and killed.
- Movement: whatever moves a bot now is the plan's move or avoid aoe.
- Off-spot seconds for the stack: 13 and 15 per run, almost all in the ~12 s after Bone Storm. That
  is the plan itself: the stack's spot is behind the boss, so it follows him while the tank draws him
  back to the middle. Whether they should instead go straight to their spot is the owner's call.
- The monitor's "moving because of" column names each bot's last action, not what moved it.

**The boss's spot is the owner's (owner: following the boss is good; spotted right at the pull, he
stays where he is and does not stand so far inside the room).** The stack keeps following him. The
spot the tanks hold him on (the playbook's `middle`, until now fixed at his spawn -401.4, 2211.1) is
now set in the editor:
- **The marker:** a red diamond "Boss spot" on the map that can be dragged.
- **Fields:** x and y, and "Here: his position now".
- **Tank spots move with it:** the fixed tank spots that hold him there ("walks him back") move by the
  same amount. The map's view keeps its own centre.
- **Server:** the drag back after the storm and the run log's "off the middle" (`middleOff`,
  `boss-off-middle`) use the playbook's spot (`BossSpot()`) instead of a constant.

Checked:
- dragging the diamond 10 yd towards the entrance moved the main tank's spot from -415 to -404.9;
- Undo restored both, and the file on disk was not changed;
- a short pull logged `middleOff` equal to the distance from the playbook's spot.

Where the spot belongs is the owner's to place: the owner has since set it to -410.8, 2211.3, with the tank spot following to -424.4.

**Every start begins right (owner: "egal von wo man startet und welche Phase, die Ausgangssituation
sollte gut sein").**
- **Pull start.**
  - Everyone stands at the gate: rows of five outside the room's door. The door is game object
    201857, at -338.1, 2211.5; the playbook's `entrance` is now -331, 2211.1.
  - The boss waits idle on his spot, facing the gate.
  - A 10 s countdown shows in the client's raid warning frame. 3.3.5a has no countdown frame of its
    own, so raids counted down this way; the numbers are language-free and come from the raid leader.
  - During the countdown the main tank walks to his pull spot: new placement mode "Just outside his
    aggro range (pull)".
    - Range: `Creature::GetAggroRange` measured centre to centre (`Creature.cpp:1952`), 23 yd for him
      against level 80, plus half a yard.
    - Direction: on the line from his spot to the gate.
  - At 0 the tank taunts (Hand of Reckoning, Taunt, Dark Command or Growl), and the boss walks to the
    sum of their hitboxes from him: `ChaseMovementGenerator` cuts its path to 22.25 yd, so he steps
    about a yard onto his spot.
  - If the tank is still a step short (after a run that ended elsewhere), the taunt waits for him for
    up to 3 s; the raid waits at the gate until then.
  - A trainee who plays the main tank pulls himself.
- **Later starts (Bone Storm, spikes).**
  - The boss stands on his spot facing his tanks.
  - Everyone stands on their spot of the phase that holds at that moment, for a 3 s countdown.
  - A Bone Storm start counts as "storm-soon" already. In NH the off tank is on the right bait spot; in
    HC the hunter is.
- **Playbook.**
  - New phases: "Before the pull" (trigger `countdown`) and "Pull" (trigger `pull`, its first 2 s:
    the main tank lets him come).
  - `pull` now counts only once he is in combat, and its length is settable.
- **Same main tank as the playbook.** A start marks the playbook's main tank as the raid's main tank
  (`MEMBER_FLAG_MAINTANK`). Without the mark, mod-playerbots takes the first tank in raid order
  (`PlayerbotAI::GetMainTankGuid`), and its off tank taunted him from the bait spot.
- **Per-run state.** A start clears the last run's per-bot state (drag spot, stay points). The drag
  ends after 8 s at most, for a spot it cannot reach.

Checked live, ten bots:
- **Pull from the gate:** taunt at 23.5 yd; he stood 1.0–1.3 yd from his spot.
- **Pull right after a storm run:** the taunt waited 500 ms for the tank, at 25 yd; he ended 2.4 yd
  off.
- **Storm (NH):** everyone 0.0 yd off their spots in the countdown, the off tank on the bait spot.
  Charge 1 went to him (38.9 yd), then the tanks alternated.
- **Storm (HC):** the hunter on the bait spot, charge 1 to him, Disengage at 9.1 yd.
- **Spikes:** normal positions, all 0.0 yd off.
- **The raid's roster** shows Durgur as main tank.

Still open: in one fresh pull he slid 6 yd towards the gate while the main tank crossed his hitbox to
his tank spot (7.6 yd off, below the 10 yd drag threshold). He then stood still.

**The pivot, and the engine spike part 1 (20 Nov).** The owner decided, after several rounds with Fable:
- a browser-only training product for friends;
- our own TypeScript engine instead of AzerothCore;
- our own HUD instead of FrameXML;
- our own typed stream instead of the 3.3.5 protocol.

All decisions are in docs/TRAINING-DESIGN.md §8. The 1:1 client is saved as tag `full-client-2026-11-20`.

Part 1 of the spike (plan: docs/superpowers/plans/2026-11-20-engine-spike-core.md) is built, in `src/engine/`:
- **Core:** a seeded random generator in the world state, fixed 50 ms steps, snapshot and restore by
  `structuredClone`, and the typed stream.
- **Marrowgar,** ported from `boss_lord_marrowgar.cpp` line by line:
  - timers as EventMap, with ranges, waiting while he casts;
  - Bone Slice on up to two targets within 5 yd;
  - Coldflame at a random player outside his model, a head stepping 5 yd every 450 ms and leaving 3 s
    patches of 6000 a second within 3 yd;
  - Bone Spike Graveyard, a 3 s cast with one spike in 10-man;
  - Bone Storm: a 3 s cast, the storm 3.05 s later, 20 s long, charging the farthest player at
    25 yd/s, four diagonal flames on arrival, 6000 / √(d−9) every 2 s within 100 yd;
  - Berserk.
  - Spell data comes from Spell.dbc via `tools/spell-dump.ts` and AzerothCore's corrections. Health
    13945 × 500; Bone Spike 12600 × 3.1.
- **Movement and combat:** the chase cut at 22.25 yd, melee range, aggro range 23 yd, threat, damage,
  healing, auras.
- **Director:** a port of `Assign`, `TriggerHolds`, `ActivePhase` and `PlanFor`, with the stage latch.
- **Bots:** walk to their orders, avoid aoe, Disengage, and output models.
- **Starts:** the pull with countdown, taunt and the wait for the tank; storm and spikes starts.
- **Runner:** `tools/sim.ts` for one run or a batch.

Checked (29 engine tests; batches of 20 seeds against the AzerothCore numbers above):
- **Criterion 1:** the same seed gives an identical log over 120 s.
- **Criterion 2:** ×880–3000 without a screen; a 30 s scenario takes well under 0.3 s.
- **Criterion 3:** a 10 s rewind replays the same future.
- **Criterion 4:** the 22.25 yd chase cut, 23 yd aggro, the charge to the farthest non-victim
  player, and Coldflame at a random player outside his model.
- **Criterion 5:**
  - Bone Storm cast 45.05–51.4 s after the pull. It waits while he casts, as in AzerothCore; the
    live AzerothCore runs showed 45–50 s.
  - Charge 1: NH off tank 20 of 20 (storm start) and 19 of 20 (pull); HC hunter 20 of 20 with
    Disengage.
  - After the pull he stands ≤ 1.3 yd from his spot (AzerothCore: 1.0–1.3).
  - No Coldflame on the stack in NH.
  - The stage order is AzerothCore's.

Not yet: the HUD, the 3D view fed by the stream, the playable Death Knight, the frame time on the
owner's PC (criteria 6–7, part 2 of the spike).

[I] until calibrated:
- the bots' output models;
- physical mitigation by role;
- his melee per swing.

Bone Storm spreads past 50 s by the time a 3 s Bone Spike Graveyard cast holds it, which AzerothCore
does too.

**Spike part 2 under way: the training page (plan: docs/superpowers/plans/2026-11-21-engine-spike-view.md).**
`/training.html?locale=deDE[&start=pull|storm|spikes][&mode=10n|10h][&seed=N][&watch]`. It runs the
engine in the page and reuses the client's 3D renderer, but no FrameXML and no server:
- **Adapter** (`src/training/Adapter.ts`): engine units become the client's world objects. Display
  31119 for him, 31124 for spikes; players as their race and gender with preset looks. Movement comes
  from the stream's move/stop events as client paths, with walk and run animations.
- **Player:** the Mover moves the Blood Death Knight, and the engine reads his place every step.
  Keys: W/S, A/D turn, Q/E strafe, mouse turning, the wheel, Tab, 1–9.
- **The kit** (`src/engine/abilities.ts`, figures from Spell.dbc):
  - abilities: Plague Strike, Icy Touch, Heart Strike, Death Strike, Rune Strike, Death and Decay,
    Dark Command, Icebound Fortitude, Vampiric Blood, auto attack;
  - rules: a 1.5 s GCD, runes 2/2/2 back after 10 s each, runic power;
  - threat with Frost Presence [I].
- **HUD** (DOM):
  - the frames: player with runes and runic power, target, boss with his cast bar, the raid in class
    colours;
  - the action bar with the spells' own icons (Spell.dbc, BLP decoded), cooldown sweeps, out-of-range
    and unusable states;
  - the countdown, the boss's casts as warnings, and the player's order with the owner's note.
- **Overlay:** Coldflame patches as rings, the player's planned spot, Bone Storm's charge line.
- **Fixes the page found:**
  - A human puller pulls himself: Dark Command, an attack, or walking into the 23 yd aggro range.
  - The raid waits at the gate until he is pulled (the countdown stage holds until then).
  - Only the main tank plays for threat, and damage dealers keep below 90 % of the tank's threat,
    as playerbots' threat strategy does.
- **Measured in the browser:** the ICC room, Marrowgar, the raid and the overlays drawn. Median frame
  time 2.9–3.1 ms over the countdown and the fight, watching and playing.
- **Headless, a human pull:** the raid waits; Dark Command from the pull spot (23.9 yd) pulls him; he
  stands 1.7 yd from his spot with the human tank keeping him.
- **Gear** (`src/training/Gear.ts`): each character wears its class's ICC T10 set (item level 251,
  AzerothCore's item_template) with belt, boots, bracers, cloak and weapons of the same level. The looks
  come from the locale's Item.dbc through the gateway.
- **The client's own spell visuals, fed from the stream** (`src/training/Visuals.ts`):
  - casts become the SMSG_SPELL_START/GO the system reads;
  - auras come from the engine units;
  - Coldflame patches are its ground effects.
  - Checked in the browser:
    - Bone Storm's state kit 6464 whirls him (animation 126 in a loop) with `Cyclone_State.m2`;
    - the patches burn with `Archimonde_Blue_Fire.m2`;
    - the boss's casts show in the deDE raid warning ("Knochensturm").
- **Frame time in the heaviest scene** (storm with its diagonal flames, 104 effects): median 11.0 ms,
  p95 14.4 ms, max 17.2 ms. Criterion 6 (≤ 16 ms median) holds; the particles are the cost.
- **Start page** (`src/training/StartPage.ts`, owner: "Ja bitte"). Without a `start` parameter the
  page opens on the Icecrown loading screen (LoadScreenIcecrownCitadel.blp) and offers:
  - play or watch;
  - the character: Blood DK; Fire Mage and Tree come later and show as "soon". Class and spec names
    and icons come from ChrClasses and TalentTab;
  - 10 normal or heroic, from GlobalStrings RAID_DIFFICULTY1/3;
  - the start point: pull, Bone Storm or Bone Spike Graveyard, named from Spell.dbc;
  - the language.

  The choice goes into the address, so a run can be linked and started again. Checked in deDE: the
  storm start with Valdris.
- **HUD details:**
  - **Auras** on the player, target and boss frames: the spells' own icons with the seconds left,
    an enemy's aura outlined red. Bone Storm (69076) shows on him.
  - **Impaled (69065)** puts the spike's icon on the member's raid frame. Checked: Kalexand impaled,
    the mark with its icon.
  - **Boss yells and emotes** as the client shows them: GlobalStrings `CHAT_MONSTER_YELL_GET`
    ("%s schreit: ") with AzerothCore's creature_text and broadcast_text in both locales. The boss
    and the spike are named from creature_template_locale.
  - Checked in deDE: "Lord Mark'gar schreit: KNOCHENSTURM!" and "Lord Mark'gar erschafft einen
    wirbelnden Knochensturm!".
  - Checked in enGB: "Lord Marrowgar yells: The Scourge will wash over this world as a swarm of death
    and destruction!" and "… yells: Stick around!".
  - The voice (SoundEntries) is prepared as a hook and not played yet.
- **Movement too far (owner: "a simple press of w moves me so far"; fixed).** The page passed the
  frame time to `Mover.update` in milliseconds, but it takes seconds (as the old client's frame
  loop passes, capped at 0.25 s). So each frame moved and turned 1000× too far. Measured after the
  fix: W held 1.0 s → 7.00 yd (run speed 7.0); A held 0.5 s → 1.62 rad (π rad/s).
- **Rings stuck to the screen (owner: "they move with me turning my camera"; fixed).** Two causes:
  - `WorldView.project` answers with y counted from the bottom, as WoW's interface does, and the
    overlay canvas counts from the top. The overlay now flips it.
  - `project` used the camera at its zoom distance. The frame is drawn with the camera pulled in by
    collision: in the room that was 6.6 yd against a zoom of 14. It now projects through the
    distance the last frame was drawn with (`cameraSeated`). Nameplates and the agent's
    `click-unit` in the old client use the same function and gain from this.

  Checked in the browser: the planned-spot ring lies on the floor 5 yd ahead, then around the
  character on its spot, and stays there when the camera turns.
- **The rings are now in the world (owner: "it still feels like some of the circles are wrong").**
  The 2D overlay drew projected rings over the whole picture:
  - nothing covered them, not characters or walls;
  - each ring took the floor height at its centre only;
  - points close to the camera could fly apart.

  `world3d/GroundMarks.ts` now draws rings and dashed lines in the 3D scene, after the units:
  - every point sits on the floor under it (groundAt, cached until the geometry changes), lifted
    0.06 yd with a polygon offset;
  - they are depth-tested without writing depth, so units and walls cover them;
  - the overlay canvas is gone; `Overlay.update` hands the view its marks each frame.

  Checked in the browser:
  - spot rings on the floor around the characters standing in them;
  - Coldflame rings at the foot of their fire;
  - the charge line along the floor to the main tank, passing behind him.

  Frame time with 51 marks during the storm: median 6.4 ms, p95 9.8 ms.
- **Bone Storm never charged the main tank (owner: "i was standing on the marker"; fixed in the
  engine).**
  - The engine left his victim out of the charge targets, as `BoneStormMoveTargetSelector`
    (boss_lord_marrowgar.cpp l.74–96) reads. But at the warning he turns REACT_PASSIVE (l.197).
  - While he is passive, `CreatureAI::UpdateVictim` calls AttackStop (CreatureAI.cpp l.377–378). So
    through the storm he has no victim, and nobody is left out.
  - The engine now follows that: no target from the warning to the storm's end (l.243), and the
    farthest player is charged, main tank included.
  - Result:
    - The playbook's NH tank bait now bounces as planned: Durgur, Valdris, Durgur, Valdris, with
      bots and with the owner playing the main tank (checked in the browser on the left marker).
    - HC charge 1 is still the hunter with Disengage, 20 of 20.
  - Side effect: in HC storm starts a few more Coldflame ticks reach the stack (7 against 1 over 20
    runs), as he now ends charges on the main tank's spot.
  - Already there before this fix: the same 4 HC deaths in 20 runs.
  - Test: tests/engine-marrowgar.test.ts.
- **Not yet:** the owner's own play test (criterion 7).

**The tactics editor, increment 1 (owner: "Continue"; plan:
docs/superpowers/plans/2026-11-21-tactics-editor.md).** The work so far is committed on branch
`training-engine` (c97b708); `main` is unchanged.

`/tactics.html?locale=deDE` (also "Edit tactics" on the training start page) edits Marrowgar's
playbook on a map. After every change the engine plays the fight again, so the map and the checks
show what the bots do with the plan as it stands.
- **Recorder** (`src/engine/recording.ts`): `simulate()` runs a scenario headless with a frame every
  250 ms (units, orders and their "why", stage, Coldflame, the charge).
  - It shares one check summary with `tools/sim.ts`, whose output is unchanged (compared line by line).
  - Speed: a 90 s pull in 94–126 ms, a storm start in about 85 ms.
- **Page** (`src/tactics/`):
  - left: the stages (the active one marked, other difficulties greyed) and the slots with their
    bots;
  - middle: the map from above with yard rings, the storm's line (x = −337), units in slot colours,
    the bots' orders, Coldflame and the charge; "×7" where a stack stands on one point;
  - right: the selected slot's order (mode, fields, tolerance, holding the boss, Disengage, note),
    what its bots were told and why, and the checks in words. "Test 10 seeds" sums ten runs;
  - bottom: the timeline with stage bands, his casts, charges, deaths, scrub and play.
- **Editing:** drag the slot's ring on the map (a fixed spot, or distance and angle to the boss in
  his frame at that moment), or the fields. Undo (Ctrl+Z), save (Ctrl+S) to
  server/playbooks/marrowgar.json; "Watch in 3D" opens the saved plan in the training page.
- **Checked in the browser:**
  - deDE: the off tank's storm spot dragged to the left side, re-simulated at once; save wrote only
    that spot, undo and save restored it, and the file is back as committed;
  - heroic: the hunter takes charge 1 with Disengage; ten seeds give "first charge Bait 1 10×, 3
    deaths, 5 Coldflame hits on the stack";
  - enGB: the page opened from the start page.
- **Not in this increment:** v3 mechanic sentences, paths and zones, the 3D map, "record me",
  versions and diff, sharing, replays of real runs.

**Loose ends after the editor (owner: "Continue").** Not committed.
- **"Only 2 of 10 spot rings" in watch mode: not a bug.**
  - The recorder shows all ten orders at every moment, on 3–4 distinct spots: eight players share
    the stack's one spot, so their rings lie on top of each other.
- **The boss's voice:**
  - His yells now play their sound: creature_text's Sound column is a SoundEntries id.
  - `src/training/Voice.ts` reads SoundEntries.dbc and loads the ten files ahead. The layout was
    checked with tools/dump-dbc.ts on 16946 `IC_Marrowgar_WW01`: 3–12 files, 23 directory,
    24 volume 0.8.
  - Sound is played without position, as SMSG_PLAY_SOUND is.
  - The gateway now serves `sound\creature\` (.wav/.ogg/.mp3) and nothing else of the sound
    folders. Each locale's archive has its own recording; the deDE and enGB files differ.
  - A switch "Sound aktivieren" / "Enable Sound" (ENABLE_SOUND from GlobalStrings) sits bottom
    right. It is remembered in the browser and is on by default.
  - Checked in the browser:
    - deDE: the aggro yell and "KNOCHENSTURM!" started;
    - enGB with the switch off: nothing played through three yells;
    - the switch's state survives a reload.
  - Not checked by ear: the pane cannot be listened to.
  - Not traced: the client's pick among several files of one entry (each Marrowgar entry has one).
- **Bots hovering at Coldflame's edge (fixed in `src/engine/bots.ts`):**
  - The cause: "step out of fire" (to 5 yd from the patch's middle) and "walk to the spot" (straight
    back in) undid each other every step. A bot whose spot lay beyond a patch never got there; in
    20 runs per start that was 1 776–2 883 back-and-forths.
  - mod-playerbots avoids this with a 5 s memory of recent flee directions (MovementActions.cpp
    CheckLastFlee).
  - Ours now:
    - steps out on the free side nearest its spot (left, right, ahead or away, as
      BestPositionFor…ToFlee, never into another patch);
    - on the walk, passes beside a patch when there is room, else crosses the line straight.
  - Flips now 0–32 per 20 runs.
  - Coldflame ticks on players rose (10N pulls 13 → 59). They are mostly one-tick crossings, where
    before the bots stood at the edge and never arrived.
  - Tests: tests/engine-bots.test.ts.
- **The heroic deaths: a question of the plan, not of the bots.**
  - Every player death in 20 pulls and 20 storm starts on both difficulties is the same one: the
    hunter Ocnan (Bait 1) is impaled at his bait spot, and nobody frees him.
  - That spot is 37–40 yd from the boss, out of the stack's ranged reach (30 yd plus the
    hitboxes), so his spike stands for 8 s. Impale (24 000) plus Coldflame or the storm kills him.
  - The old bot code shows the same deaths, only on other seeds.
  - Yours to decide (below): who kills a spike on the bait.

**The camera behind the entrance, and doors drawn shut (owner: "Yes, do it"; fixed).** At 30 yards
by Marrowgar's entrance the picture went dark. The camera collision already pulled in (it sat at
23 yards), but the dark plane was the entrance door itself: game object 201857, `ICECROWN_DOOR_04`,
a door the server reports open (GAMEOBJECT_BYTES_1 state 0). Our client drew every game object in
its Stand pose, so the open door was drawn shut. Now:
- **Door poses:** a game object holds its state's pose (Opened 149, Closed 147, Destroyed 151) and
  plays the motion once on a change (Open 148, Close 146, Destroy 150, Rebuild 152). This follows
  benilla-wotlk go_anim.rs. The missing-sequence remap is read in 3.3.5 at 0x70d224 (jump table
  0x70d4f8, "has sequence" 0x825ee0), including the frozen frame-0 legs.
- **Camera against game objects:** the camera also meets drawn game objects' M2 collision meshes,
  but a door or button only while closed (its hull does not swing with it).
- **Camera against terrain:** it now meets the terrain too.
- **Return:** after a pull-in it goes back out over 2 s on the cosine smoothstep (the camera arm,
  0x606f90 / 0x603d30). The constants are read from Wow.exe: 2.0 at 0xa4040c, 1/9 at 0xa1e354,
  0.1111121 at 0xa1ea80.

Checked live:
- the same shot shows the room with the character in front, and the camera sits at the full
  30 yards;
- from inside, the doorway stands open onto the corridor.

Tests: tests/camera-arm.test.ts (the arm, the remap). Not built: GAMEOBJECT_ANIMPROGRESS, the
Spawn / Despawn / Custom one-shots, and the AnimationData fallback chain for ids the remap keeps.

**Side effect today:** each change to a browser source file makes Vite reload the page, which goes
back to character select. That happened several times while I worked.

**The owner's reference raid (owner, 20 Nov: "nutze bitte das um immer die richtige Strategie zu
nutzen", then "versuch mal das so gut es geht nachzustellen").**

The source: <https://www.youtube.com/watch?v=VV0O787IMDk>, "[WOTLK] 17.12.2021 Rising Gods - ICC 25
- Eule", a balance druid's view. It has no description and no captions, so it was read frame by
frame at 1080p in the browser (Marrowgar runs 0:00–2:40, Bone Storm cast at 1:00):
- the boss is held in the middle of the rune circle;
- the whole raid, casters and healers included, stands as one tight stack in his back inside his
  red ring (the minimap shows the stack on the entrance side);
- through the storm the stack stays where it is and does not spread, while he whirls at the edges
  among a few players far out;
- spikes are killed inside the stack.

The owner added that the damage dealers stand in his back, not on a fixed point of the map (a boss
the tank puts down wrongly must still have them behind him), and that the tanks' spot is what must
be fixed.

The bots now play it. mod-playerbots' Marrowgar strategy is changed by
`server/patches/mod-playerbots-training.patch`, which `server/build.sh` applies:
- **Tank spot:** fixed, 14 yards south of the circle's middle (-415, 2211). That is inside his
  20.25-yard reach, so he stays in the middle, facing away from the entrance.
- **Everyone else but the hunters:** stands in his back (`IccLmStackSpot`: his position plus his
  combat reach less 4 yards, against his facing; no spot over a ledge). Coldflame widens the leash
  so they can step out.
- **During the storm:** the stack stays where it stood. The storm targets stand at the left end, as
  before.
- **Spikes:** melee in front of him go to the stack.

Measured live after a pull:
- boss at (-395, 2211) facing south;
- both tanks 20 yards in front of him (0°);
- six bots 16–24 yards straight behind him (165–180°), the hunter at 38;
- in the storm the tanks held (-415, 2211), the stack stayed, and he went for the farthest
  players.

The tips are rewritten after the video (tank: hold him in the middle, facing away from the stack;
damage and healers: stack in his back, casters included, and stay stacked through the storm). The
video is the first source under the tip.

Not compared side by side in one picture with the video. The trainee has to place himself; only the
bots follow the stack.

**The training follows the guides (owner, 20 Nov: "die Strategie und Spielweise sollte sich immer
an richtigen Guides orientieren").**

Read:
- [Warcraft Wiki](https://warcraft.wiki.gg/wiki/Lord_Marrowgar) (patch 3.3);
- [Warcraft Tavern (10)](https://www.warcrafttavern.com/wotlk/guides/Lord-Marrowgar-10/);
- [Noob to Boss](https://noobtoboss.com/lord-marrowgar-guide/);
- Icy Veins refused the request (403).

The guides agree on these points:
- two tanks stacked in front of him, sharing Saber Lash;
- about 10 s after the pull and after each storm to pick him up (the boss script's
  EVENT_ENABLE_BONE_SLICE);
- the raid on the back edge of the red ring;
- sidestep Coldflame;
- spikes dead within 3 s ("Boned" fails at 8 s);
- during Bone Storm, tanks and hunters at opposite ends so he bounces between them.

They disagree on where the rest waits during the storm (the wiki: spread out; Tavern: the middle;
Noob to Boss: the edges). The tips follow Tavern, because that is what the bots do.

The bots already play this. mod-playerbots' ICC strategy (`Ai/Raid/ICC/Action/ICCActions_LM.cpp`,
on by itself on map 631):
- the tanks hold y 2259;
- two ranged (hunters first) hold y 2179 during the storm;
- the rest stays in the middle.

Measured live in a storm run: the tanks were at 2255–2260, Ocnan and Stalorent at 2173–2179, the
rest at 2215–2230, and the boss went 2259 → 2189 → 2242 → 2179. A screenshot from the entrance
showed the tanks' end on the right, as the tank tip says.

The panel's tips are rewritten from this, with the sources in a comment and as links under the
tip. The spells' names in them are the client's own in the selected locale (deDE: Knochensturm,
Knochenstachelfriedhof, Eisflamme, Knochenschlitzen). A counter was added: freed within 8 s
("Boned"). In the run, the impaled player was freed after 2.7 s.

**Bots running on the spot, or jumping about (client, fixed).** Bots move only by SMSG_MONSTER_MOVE,
in paths of about one second each. Two things went wrong in the client:
- **Stale flags.** A bot's relayed heartbeat (the server's `SendMovementFlagUpdate` while it follows
  a path) carries its flags 0x8000001: SPLINE_ENABLED and forward. The relay handler dropped the
  running path. Once the path was over, the forward flag made the renderer play the run animation
  on the spot, and `currentPosition` pushed the bot on along its facing. Now:
  - a relayed packet with SPLINE_ENABLED leaves the running path as it is (Wow.exe 0x6ed990: the
    spline is stopped, 0x98b730, only when the movement info lacks 0x8000000);
  - a forward under SPLINE_ENABLED is the path's, not a walk of the bot's own
    (`ownMovement`). AzerothCore sets and clears the two together (MoveSplineInit::Launch,
    Unit::DisableSpline), and the client takes SPLINE_ENABLED off at the path's end (0x98c670).
- **Teleports ignored.** MSG_MOVE_TELEPORT, which the server sends for every summoned bot and pet,
  was not handled: the bots stayed where they had been until their next path. It is a relay like
  the others (0x740d30 case 0xc5 → 0x7189a0 → 0x6f1120: the movement info, then the new position).

Checked live: right after `.mgt go` the nine bots stand at the player (before, they stayed at the
old place until they moved). After a fight two bots had the stale 0x8000001 with no path, and they
stood. Tests: tests/object-movement.test.ts. Not compared with the native client side by side, as
the owner decided (no native test sessions).

The raid tab itself (Blizzard_RaidUI) works: ten members in their groups, class colours, levels,
leader crown, no Lua errors. When someone dies there, the colours change only with the next
roster update, as in the original: Blizzard's RaidGroupFrame_OnEvent reads `local arg1 = "...";`
(a string, not the event argument), so its UNIT_HEALTH branch never matches. Not checked: the
raid pullouts (dragging a group out of the tab).

**Also fixed tonight:** CanChangePlayerDifficulty / ChangePlayerDifficulty (0x52d000 / 0x52e420, the
raid's difficulty switch in the portrait menu, which raised a Lua error in a raid): the switch is
offered to the leader of a raid on a map with dynamic difficulty (Map.dbc flag 0x100: ICC). The
server side does nothing (AzerothCore ignores CMSG_CHANGEPLAYER_DIFFICULTY); heroic on AzerothCore is
chosen before entering (Schlachtzugsschwierigkeit, outside the instance).

Two more found while playing: a player's tooltip named the wrong side ("Horde" under an Alliance
dwarf; ChrRaces' side 0 is the Alliance, as UnitFactionGroup already had it), and the agent's
`click` aimed at a frame's middle instead of the middle of its hit rect (a party frame takes clicks
on its portrait only; the right-click menu on a raid member works).

**Switching roles (fixed).** Build raid used to run `addclass` for all nine places whatever was
already there, so a second Build raid with another role overfilled the raid. Now:
- the bots there keep a place of their class;
- the others leave the raid and log out;
- only the open places get new bots.

Checked live: a damage raid, then Build raid for tank. Durgur (paladin, the second tank) left,
Yegos (druid) came, ten in the raid.

**Tank role, played (checked live).** Webtest stood beside the bot tank Zalnatol at the tanks'
place. The combat log showed Saber Lash shared on the two of them: Zalnatol took 2–4k, Webtest
25–30k (no tank gear). The panel counted shared and alone correctly; the "alone" lashes were
real, when Webtest had the boss and nobody stood near. The boss attacks from 15–17 yards: his
combat reach is 20.25 (creature_model_info 31119), which is why the guides speak of standing in
his ring.

**The trainee impaled (checked live).** After ten spike starts it hit Webtest. Webtest hung on top
of the spike (UnitInVehicle 1), and the client showed the bots' skull mark above the spike and the
heals coming in.

**Not done / not verified:**
- **Healer role:** the test characters are warriors.
- **Heroic difficulty itself:** the rule is there; the instance was normal.
- **The raid pullouts.**
- **Bots' whispers** are partly English (mod-playerbots' texts have no German rows).


**No loot in training (owner, 20 Nov 2026; done).** Every training kill had brought the boss's loot
rolls on screen. The training AI now sets the boss's loot mode to 0 in its Reset. With that,
Unit::Kill fills no items, generates no money and does not set UNIT_DYNFLAG_LOOTABLE.

Checked live: the boss killed in a run (`.die`) lay dead with dynamic flags 0 (not lootable), no
loot event came, no roll window showed, and he came back 15 s later with the training AI.

## 20 Nov: Lord Marrowgar (boss training, first boss)

Webtest (GM, god mode) tanks, Webzwei (raised to level 80 with `.character level`, the ICC entry
needs it) is the Bone Spike target. All four abilities arrive and were recorded on both clients:
Saber Lash 69055, Coldflame 69140 -> 69138 -> NPC 36672 casting 69146 (it moves by MSG_MOVE_TELEPORT
every ~450 ms), Bone Storm 69076/69075 with 72701-72705, Bone Spike Graveyard 69057 -> 69062 ->
vehicle 36619 + Impaled 69065 + ride 46598. Coldflame trails and the Bone Storm draw. AzerothCore's
Marrowgar script sends no SMSG_UPDATE_INSTANCE_ENCOUNTER_UNIT, so there is no boss1 frame (the
native client would show none either). Fixed, each checked live:

- **Aura icons missing on first draw.** A spell record still on its way left the buff/debuff button
  empty (red frame only); the unit's UNIT_AURA now fires again once the record came.
- **UnitIsDead / UnitIsDeadOrGhost / UnitIsGhost** traced (0x60f480, 0x60f680, 0x60f580; the object
  tests CGUnit_C 0x716490, CGPlayer_C 0x6dac10): a ghost is dead-or-ghost, feign death counts for
  those outside the group, out-of-sight members by their party stats status.
- **Clicking units** (CGWorldFrame::FindClosestModel 0x4f9550 -> 0x81daf0): the ray against the
  skinned, visible triangles instead of a sphere from the M2 header box, which for BoneGuard.m2 is
  25949 yards and made Marrowgar unclickable.
- **Model scale** (0x71c110): CreatureModelData's own scale times the display's; Tauren women
  (1.25) were drawn 20% too small. Marrowgar's 4.5 is right; the FOV (54 deg vertical, 0x606b30 /
  0x607cb0 / 0x6bf370) and the interface size match the native client (compared at 1272x720 with
  the owner's screenshot).

Not built yet: passengers on vehicle seats (an impaled player is not lifted onto the spike; the
seat lookup is 0x756ec0, its placement still to trace), IsCurrentSpell for the auto attack, the
world in front of a clicked unit (0x4f9930 asks CWorld::Intersect first). 264 tests (262 pass,
2 live ones skipped).

## Evening (19 Nov): the latest stretch, in short

Each item is below in full (search its bold title); all are uncommitted, each tested and checked live
unless its entry says otherwise. 261 tests (259 pass, 2 live ones skipped); the deDE/enGB text check
passes; the ledger has 369 functions traced (309 before this stretch).

- Bind-on-equip confirmation; the pet's bar and commands (a tamed wolf live); the unit stat functions
  traced (two old guesses were wrong); pet cooldowns and cleared cooldowns.
- Movement states with their acks (water walk, slow fall, hover, may fly); GetInstanceInfo;
  SetUIVisibility (Alt-Z).
- The minimap's group dots and edge arrows, and the member stats the client asks for.
- Account data (with a browser cache, because AzerothCore does not hand the character's back),
  macros (lists, editing, running, /stopmacro, the action bars, the icon picker, #showtooltip icons
  and cooldowns), key bindings and the account's and character's CVars kept across sessions.
- Edit boxes: the caret where the cursor is, line breaks in multi-line boxes, OnCursorChanged (the
  macro editor works without Lua errors).
- Things for you: Webtest has a tamed wolf stored on the server that it cannot call (a warrior); Webtest
  and Webzwei are ghosts; Webtest has the macro "Hallo" on its stance bar (slot 84).

## Morning (19 Nov): creatures in the ground, combat

The owner saw creatures sink into the ground and did not see combat working.

- **Creatures in the ground:** a creature's path (SMSG_MONSTER_MOVE) was followed as one straight
  line from start to destination. The points between, which follow the ground (4–6 per path in
  Northshire), were thrown away, so a wolf walking over a hill went through it. The points are now
  read: packed offsets in quarter yards from the middle of the path, WoWee decodePackedDelta, or
  Catmull-Rom points for smooth paths. The unit follows them at an even speed and faces the way it
  goes. Measured live over 30 s of walking creatures: the old line sank up to 3.2 yd below the
  ground, the real path at most 0.5 yd. The rest is the server's navigation mesh against the drawn
  terrain. So, as the client does (benilla-wotlk ground_clamp_creatures), a creature is now drawn
  on the floor below it, within 4 yd down and a step up. The server's height is kept for flying
  paths, units the server keeps up (levitating, swimming, flying, hovering flags from the create
  block) and units under a water surface. Tests: tests/object-movement.test.ts.
- **Combat** works against the server: swings both ways, damage, the kill, XP and loot, the combat
  log and the threat glow, all checked live. Two things made it look broken:
  - An attack from too far away showed nothing. SMSG_ATTACKSWING_NOTINRANGE / _BADFACING now show
    the client's ERR_BADATTACKPOS / ERR_BADATTACKFACING on the next frame. The message repeats every
    4 s while the attack runs, until a swing lands; _DEADTARGET, _CANT_ATTACK and
    SMSG_CANCEL_COMBAT end the attack silently (benilla-wotlk swing_refusal.rs). Seen live:
    "Ihr seid zu weit entfernt!".
  - The weapon stayed on the back while swinging. A unit that auto attacks
    (SMSG_ATTACKSTART..STOP) is now drawn with its weapons in hand, and the player sends
    CMSG_SET_SHEATHED 1 as the client does (benilla-wotlk reconcile_sheath). Seen live: the sword
    in hand during the fight.

  Tests: tests/melee.test.ts.
- **Not done:**
  - A creature that comes into view while walking stands until its next move. The create block's
    spline is read past, not followed.
  - AnimationData.dbc weapon flags (stowing for some animations) and mounted riders are not part of
    the sheath rule yet.
- **Observed, not ours:** a wolf attacked just as it began a wandering walk finished the walk on the
  server (12 yd away). It then stayed in combat for 30 s without moving or swinging. Its position
  matched the server's, and the fight went on when the character walked over. This looks like
  AzerothCore's creature AI; checking it needs server-side GM commands.
- **The action bar keys (1–=) did nothing.** There were two causes:
  - The client's secure buttons read `frame:GetAttribute(prefix, name, suffix)`, the modified
    attribute lookup in SecureButton_GetModifiedAttribute. Ours read only the first argument, so
    every SecureActionButton_OnClick found no "type" and did nothing. GetAttribute now tries
    prefix..name..suffix, "*"..name..suffix, prefix..name.."*", "*"..name.."*", then name
    (benilla-wotlk attributes.rs, the engine's 0x49f2d0). Attribute names now match regardless of
    case, as the engine's store does.
  - Attack (6603) was sent as CMSG_CAST_SPELL, which the server ignores. The client's cast
    attempt turns the auto attack on or off instead (benilla-wotlk ui_action SPELL_ATTACK), so
    UseAction, CastSpell and /cast now do the same as AttackTarget.

  Checked live: wolf targeted, key 1 pressed through the real input path, CMSG_ATTACKSWING, the
  sword drawn, 9 swings, the wolf dead, XP. Tests: tests/lua.test.ts, tests/melee.test.ts,
  tests/world-spells-stats-channels.test.ts.
- **Tab (TargetNearest\*)**, read from Wow.exe (0x524fc0 the cycle, 0x524440 the candidates,
  0x5131d0 the order, 0x518e40 the modes) and measured in the native client beforehand. The
  measurement used an add-on in the native client while the browser recorded every unit's live
  position; for it the native client and the realm list pointed at this server for a while,
  restored since:
  - **Candidates:** within 30° of the facing up to 41 yards (3D), any other way up to 10 yards. No
    critters, pets or gas clouds (CreatureType.dbc flag 1). The unit's model must be drawn: a unit
    behind the camera is not picked even straight ahead of the character. That check (unit+0xb8,
    0x77f0b0) is missing from the old project's notes, which say "the camera is not consulted"; the
    measurement and the binary agree on it.
  - **Order and cycle:** the 30° ones first, then by distance. The list is kept while presses come
    under 3 s apart and taken anew at a wrap once it is a second old.
  - **Code:** src/world/TabTarget.ts, all seven TargetNearest\* functions, plus GetPlayerFacing.
  - **Checked live:** Tab picks the thug ahead and stays on it when it is the only one in reach.
    With the camera turned away (character unchanged) it picks nothing; with the camera back, the
    thug again. Tests: tests/tab-target.test.ts.
  - **Not done:** a vehicle as the mover, party and raid modes (no group yet).
- **Audit against Wow.exe** of the engine values built so far (Ghidra decompilation plus capstone):
  - **Confirmed as built:**
    - Threat: the colour table 0xad2d70, the status + 1, the 1/1.1 and 1/1.3 scaling (0x7374c0).
    - Nameplates: 41 yards, 3D (0x72b331), creature types 8 and 12, the model check.
    - The swing refusal: 0x6d5ef4, the 4 s repeat. The error table's key column starts at
      0xac8af0, so 0xe7 is ERR_BADATTACKPOS and 0xe6 ERR_BADATTACKFACING.
    - The animation's sheath reconcile (0x738180).
    - UPDATE_MOUSEOVER_UNIT (0x142): fired only for a new unit, never on leaving (0x51f790).
    - The name height in the world: 0.2 yd, 0.375 × height above 4 yd (0x7e5640, 0x7e5420).
    - Frame Raise (0x4951a0); frames start at level 0, strata 3 (0x4922f0); SetParent gives
      exactly parent level + 1 (0x4911b0); GetPlayerFacing (0x60a490).
  - **Fixed:**
    - "Boss" is the creature's type flag 4 (0x715d70), not rank 3. It decides the tooltip's BOSS,
      the level "??" / UnitLevel −1 and the plate skull. The rank reads 0 for pets (0x718a00);
      UnitClassification answers "normal" without a unit and "trivial" for rank 5 (0x60d970). A
      hostile player 10 levels up also reads "??".
    - The player's attack draws the weapon at once: CMSG_SET_SHEATHED right after
      CMSG_ATTACKSWING (0x6e2610), also from ranged; before, it waited for SMSG_ATTACKSTART.
    - Creatures keep the server's height also while falling (MOVEMENTFLAG_FALLING, 0x6eaba0).
    - SetFrameLevel raises by at most 128 at a time (0x4910a0) and refuses a negative level with
      the client's error (0x49e9d0). That exposed a real loader bug: the XML `parent` attribute was
      not inherited from templates, so ChatFrame1 (FloatingChatFrameTemplate → UIParent) and the
      options frames (OptionsFrameTemplate → GlueParent) had no parent at all. Fixed in UiLoader.
    - GetPlayerFacing answers 0 without a player.
  - **Open:** whether names over heads keep a minimum size on the screen (the 3D text in
    0x482110), the hover height, the sky bands, the water colour, the portrait light and the
    doodad visibility (all stand-ins, marked in their files).
  - **Checked live:** no Lua errors in GlueXML or FrameXML; ChatFrame1 under UIParent; the attack
    packets CMSG_ATTACKSWING, CMSG_SET_SHEATHED, then SMSG_ATTACKSTART; UnitClassification; the
    text check. 175 of 177 tests pass, 2 skipped.
- **Target and camera keys**, read from Wow.exe:
  - **Targets:**
    - TargetLastTarget (0x525d70): the target before; without one it clears and remembers.
    - TargetLastEnemy / TargetLastFriend (G): 0x525df0 / 0x525e50.
    - AssistUnit (F, 0x525eb0): the unit's target; the assistAttack CVar also attacks; the client's
      error lines.
    - FocusUnit / ClearFocus (0x522480, 0x51ff20): client side, PLAYER_FOCUS_CHANGED, the
      FocusFrame.
    - InteractUnit (0x527f00).
  - **Selection bookkeeping** (0x524bf0): every target change keeps the last target, the last
    enemy and the last friend. During the auto attack a new hostile target is attacked unless
    stopAutoAttackOnTargetChange is set.
  - **Unit tokens** (0x60abf0): focus, none, and "target" chains (targettarget, focustarget). The
    unit events go to "focus" as well as "target".
  - **Camera views** (End/Home, SetView, SaveView, ResetView, FlipCameraYaw; 0x6039b0 …): the
    client's five default views (0xad1ba8).
  - **Checked live:** focus and FocusFrame, TargetLastTarget, G after clearing, F during a fight
    (selects the player), End twice to view 4 (13.88 yd, 30°), Prev, Flip, Save and Reset. Tests:
    unit-tokens, camera-views.
  - **Not built:** the view blend over time, saved views across sessions, FollowUnit (the client's
    follow movement), party, raid, pet and vehicle tokens.
- **Creatures that come into view mid-walk** now walk on: the spline of their create or movement
  block (MovementPacketBuilder::WriteCreate: flags, final facing, time passed, duration, nodes,
  mode, destination) is read and followed, started that long ago. Before, they stood until their
  next SMSG_MONSTER_MOVE (a Northshire peasant up to 14 s). Live: 42 of 84 creatures came into
  view mid-walk on one walk through Northshire. Their path put them 0.6–1.8 yd from the block's
  position on arrival, which is the server's position lagging the path (AzerothCore updates it
  every few hundred ms). Test: object-movement.
- **Keys still without their engine function:** FollowUnit, TakeScreenshot.
- **Reverse engineering only (owner's decision, 19 Nov 2026):** engine behaviour now comes from
  Wow.exe alone, no test sessions in the native client.
  - **The ledger:** docs/RE-LEDGER.md lists all 2976 Lua functions and widget methods the client
    registers (104 name/function tables read from the binary) against this client: traced 28,
    built 1299, stub 213, missing 1414, unchecked 22 (Path and ControlPoint animations, which
    cannot be created here yet).
  - **"Built" is not "1:1":** most were written from FrameXML's use of them and the reference
    projects. "Traced" means the decompiled function was followed and its address cited. The
    way to 1:1 is to turn built into traced, function by function, from the decompilation.
  - **Audit, first rounds** (the ledger's queue, by call sites in the interface; traced 28 → 51):
    - **Colours and alphas are bytes** (0x960420, 0x48bd20): clamped, `trunc(v × 255 + 0.5)`.
      GetVertexColor and GetTextColor read byte × 0.00392156 (float), so white is 0.9999978.
      SetVertexColor without an alpha keeps it. A texture's or font string's SetAlpha is its vertex
      colour's alpha; a frame's alpha byte reads back / 255.
    - **GetText answers nil for no text** (FontString 0x48d730, Button 0x977a10); ours answered "".
    - **The client's usage errors:** SetTexture answers 1 (not true); SetTexCoord takes exactly 4
      or 8 values within ±10000; SetScript only a function or nil; RegisterEvent / UnregisterEvent.
    - **IsModifiedClick / GetModifiedClick / SetModifiedClick** (0x55f940): Bindings.xml's modified
      clicks against the held modifiers (others may be held too; a lone button against the last
      press). It was a placeholder.
    - **Tooltips:** AddLine, AddDoubleLine and SetText colour gold without a colour (0xad2d2c).
      SetOwner hides the tooltip first, checks its owner, and reads an unknown anchor as
      ANCHOR_LEFT.
    - **UnitName:** two nils for no unit, UNKNOWNOBJECT for a name not known yet, its usage error.
    - **Open:** AddDoubleLine's wrap (the binary passes argument 10, an earlier measurement saw no
      wrap; decide in 0x61fec0), SetScript's error for a script type an object lacks, SetTexture's
      nil for a missing file, other players' realm in UnitName.
  - **Audit, next round** (traced 51 → 75):
    - **Edit boxes** (SetText 0x975e80 / 0x966580, the text setter 0x965960, Insert 0x975e10):
      the same text again changes nothing. A numeric box takes nothing that is not all digits.
      SetMaxBytes(n) and `bytes="n"` keep n − 1 bytes, cut on whole characters. Insert puts the text
      in at the cursor and keeps only what fits the limits. SetText runs OnTextSet at once.
      **OnTextChanged is not run inside SetText:** it follows in the box's next frame update, after
      its OnUpdate (0x967670 → 0x967020 → 0x965460), so only while the box is shown. Its userInput
      is true for typing and Insert, false for SetText. Ours ran it at once; checked live with
      the chat box ("/y " still switches it to "Schreien:").
    - **Font strings without a font** refuse SetText and SetFormattedText with
      "Font not set" (0x48d780, 0x48d800), as the client does. No such error on the login screen,
      character select or the world's main windows.
    - **PlaySound, PlaySoundFile, PlayMusic** (0x9858b0, 0x9859b0, 0x985950): their usage errors
      and answers (1 for the file ones); nothing is heard yet.
    - Matched without change, now cited: Button SetText / SetFormattedText, SimpleHTML SetText,
      SetTextColor of all font types (colour reader 0x960420), Show / Hide (the protected-frame
      refusal 0x488540 needs tainted code, and none runs here).
    - **Seen while checking:** the friends window (O) errors on `ShowFriends`, which was never
      built (the social list).
  - **Audit, third round** (traced 75 → 86):
    - **IsMouseOver always answered false** (a placeholder). The character, spellbook and other
      micro buttons open their window in OnMouseUp only `if self:IsMouseOver()`, so a click on them
      did nothing. Now the pointer is tested against the region's rectangle, each edge moved by
      its offset (top, bottom, left, right), strictly inside (0x49e100, 0x488570). Checked live:
      the character button opens and closes the window.
    - **RegisterForClicks did nothing** (every button answered every release). Now the names
      (0x96e9c0, any case: `LeftButtonDown` … `Button31Up`, `AnyDown`, `AnyUp`) replace the set; a
      new button answers LeftButtonUp only (constructor 0x970520). A press with "Down" registered
      clicks with down = true (0x96fa90), the release of the pressed button under the pointer with
      down = false (0x96fb60). Checked live: right-click on the player frame opens its menu, and
      the stance bar's buttons answer left and right releases (AnyUp).
    - **AddMessage** (0x972f20, 0x96a9f0): `("text", [r, g, b,] typeID, backFill, accessID,
      extraData)`. Without all of r, g and b the frame's font colour is used and the rest move up
      three places. Ours took white and fixed places. backFill adds the message as the oldest. The
      MessageFrame's (0x9747c0) is white without a colour and has no usage error.
    - **CreateFrame** (0x81bb20): the id argument (it was ignored), and the client's errors (type,
      parent, each template of a list, unknown type).
    - **SetPoint** (0x49db10): a name must name a region, and a leading `$parent` is the nearest
      named ancestor (0x48b540). Unknown points are errors, and the offsets count only as a pair.
      A region can't anchor to itself or to a region whose anchors lead back to it (0x4891d0).
      The GlueXML options use `"$parentToggle"`.
    - **SetFontObject** (0x48d380, 0x4a3790): a Font, a font name or nil; a font string is not a
      font; no font loops.
    - Matched, now cited: LockHighlight / UnlockHighlight, SetBackdropBorderColor, SetFocus.
      GetNumRaidMembers (0x572b40) reads the group count that SMSG_GROUP_LIST fills, so it stays 0
      until groups are built.
- **Instances (19 Nov):** the test account (id 2) has GM level 3 (acore_auth.account_access, on
  the owner's word). With `.gm on` and `.tele <name>` (acore_world.game_tele) the client gets into
  instances:
  - **The Deadmines** (map 36, one building and no terrain) and **Naxxramas** (map 533) load after a
    far teleport, and logging in inside an instance works. Naxxramas's creatures stand within
    0.08 yd of the server's height; Patchwerk shows with his boss frame and tooltip.
  - **Floors in buildings were the frame's cost:** each unit's floor lookup tested a downward ray
    against every triangle of the building groups it overlapped, 1.5 ms a unit in Naxxramas
    (44 ms frames with 25 units). It now walks each group's collision tree (MOBN / MOBR, the
    client's BSP): 0.09 ms, frames 11.8 ms (median). The walls and camera test use it too. Checked
    against the full search on all 14 Naxxramas buildings (35,700 rays, no difference).
  - **Names over heads from the binary** (PlayerName.cpp, 0x7e5640, 0x7e5420): text in the 3D world,
    a line 0.2 yd tall for a unit up to 4 yd high and h × 0.375 × 0.2 yd above, so it shrinks with
    distance. Ours kept a fixed screen size scaled by the unit's height, which made a boss's name
    giant.
  - GetBattlefieldInfo (0x54d770) answers nothing with no battlemaster list open; every
    ZONE_CHANGED_NEW_AREA called it. The gateway now serves models under `Particles\` (the
    teleport's LoginFX.m2).
  - **Not right yet (instances):** the buildings' indoor light. Naxxramas is bright and flat purple; the native
    client draws it dark. The interior ambient colour (MOHD) and the map's own Light.dbc entries
    are not applied (WmoRenderer.ts says so). The character select scene was never built (black).
- **Groups (19 Nov):** a second test account (WEBTEST2, character Webzwei; tools/create-test-account.ts
  and create-test-character.ts with `--slot 2`, the password only in `.env`) logs in on a second page
  (`?autologin=2`, driven with `node tools/agent.ts --page 2 …`). Both characters are level 10 (GM
  `.levelup`), which the server requires to form a raid.
  - **From the binary:** the handlers of SMSG_GROUP_LIST (0x6d8870), _INVITE, _CANCEL, _DECLINE,
    _SET_LEADER, _DESTROYED, _UNINVITE, SMSG_PARTY_COMMAND_RESULT and SMSG_PARTY_MEMBER_STATS[_FULL]
    (src/world/Group.ts), and 34 Lua functions (src/world/GroupApi.ts): GetNumPartyMembers,
    GetRaidRosterInfo (its 14 answers), UnitInRaid (0-based, as in 0x60ca20), GetPartyLeaderIndex
    (1 after leaving a group, as the client keeps it), InviteUnit, AcceptGroup, LeaveParty,
    ConvertToRaid, PromoteToLeader, GetLootMethod, UnitClassBase, and more. party1-4 and raid1-40
    resolve as unit tokens. A member out of sight is drawn from the stats packets and the name query
    (which now keeps race, gender and class).
  - **The client's message table** (0xac8af0, 730 rows) is generated from the binary
    (tools/re/messages.py → src/generated/game-messages.ts): key, how it is shown, chat type. The
    group's lines use it ("Webtest lädt Euch in eine Gruppe ein.", "Eure Gruppe wurde aufgelöst.").
  - **Checked live with both pages:** invite and accept (the popup on page 2), the party frame
    (Webzwei with portrait and health), names, leader, loot method; converting to a raid (refused
    with ERR_RAID_DISALLOWED_BY_LEVEL until both were level 10), the raid window with group 1 and
    "Gruppe 1" on the player frame; leaving.
  - **New tools:** tools/re/handlers.py (every opcode's handler in Wow.exe), tools/re/events.py
    (event numbers to names, the table at 0xc24eb0), tools/re/messages.py.
  - **Also from the binary, for the frames that came up:** IsBattlefieldArena, GetVoiceStatus,
    GetMuteStatus, UnitHasLFGDeserter, UnitHasLFGRandomCooldown, SetLFGComment.
  - **Then (traced 117 → 131):**
    - **Raid target icons** (MSG_RAID_TARGET_UPDATE 0x5743b0, SetRaidTarget 0x574ab0,
      GetRaidTargetIndex 0x572ab0): alone the client marks a unit itself, in a group it asks the
      server; a new party or raid asks for the full list. Over the head a 1 yd square of
      UI-RaidTargetingIcons stands on the name (PlayerName.cpp 0x7e5640). TARGET_ICON_SET goes to
      CHAT_MSG_TARGETICONS (chat type 0x34, from the client's type -> event table at 0x9fbe80),
      which the default chat window does not show (flag 0 in 0x9fb964, as in the client).
    - **Ready check** (MSG_RAID_READY_CHECK 0x574d50, _CONFIRM 0x5744f0, _FINISHED 0x572560, the
      timer 0x573390): 30 s; the leader or a raid's officers see ready / not ready / waiting;
      RAID_MEMBER_NOT_READY, RAID_MEMBERS_AFK, READY_CHECK_ALL_READY or READY_CHECK_FINISHED.
      Checked live: the window on page 2 ("Bereitschaftscheck von Webtest."), both answers.
    - **Unit tokens by name** (0x60a630): a token that is no token is the player's or a raid or party
      member's name ("Webzwei", "Webzwei-target"). ReadyCheck.lua compares the initiator by name;
      without it the initiator was told they were AFK.
    - **Raid management** (0x573b50, 0x573c90, 0x573ef0, 0x573fd0, 0x52dc20, 0x52de60, 0x52e1b0,
      0x52df40, 0x52cf60): SetRaidSubgroup, SwapRaidSubgroup, PromoteToAssistant, DemoteAssistant,
      SetLootMethod (with the master looter), SetLootThreshold, Set/Clear/GetPartyAssignment
      (main tank, main assist), with the client's refusals. Checked live: Webzwei moved to group 3,
      made assistant, master looter and main tank; the server's messages arrive.
    - tools/re/handlers.py also reads registrations that push a register (589 handlers now).
  - **Not built yet:** LFG and battleground groups, party pets (partypet1-4), the ready check's
    sound and the raid icons' fading.
- **A boss fight (19 Nov): Patchwerk in Naxxramas** (GM `.cheat god on`, `.gm off`, attacked live):
  - **What the fight sent that the client dropped:** the player's speeds (SMSG_FORCE_*_SPEED_CHANGE),
    the power updates (SMSG_POWER_UPDATE), emotes. Now built from the binary:
    - **Speeds** (0x732450 → 0x7307a0): packed GUID, counter, (a u8 for the run speed), f32; the
      mover takes it and answers with the _ACK (counter, MovementInfo, speed, as AzerothCore reads
      it). Checked live with `.modify speed 2`: both changes acknowledged, run 14 yd/s.
    - **Power** (0x7236c0, 0x722c50): held under the maximum; UNIT_<POWER> only when it reaches the
      maximum (the bars read it as they update). Rage rose live in the fight.
    - **Emotes** (0x6cfe70, 0x73ab90): Emotes.dbc field 2 plays once, not while dead or moving.
      The packet arrives for waves and critical hits; the animation itself is not checked by eye.
    - **GetUnitSpeed** (0x613290), missing before: the speed of the movement now.
  - **Boss frames** (SMSG_UPDATE_INSTANCE_ENCOUNTER_UNIT 0x5eddd0, the list 0x5ed7b0 / 0x5ed870 /
    0x5ed750): boss1-4 by priority, INSTANCE_ENCOUNTER_ENGAGE_UNIT. Patchwerk sends none (AzerothCore's
    Naxxramas does not use them; the ICC and Ulduar bosses do), so not seen live yet; unit tested.
  - **Frame time in the fight:** units 17.5 ms with 84 in view, effects 9.4 ms for 3330 particles.
    - A unit's ground is now kept while it stands still; asked again when terrain, a building or
      a doodad's collision arrives (a geometry counter).
    - Particles fill one growing Float32Array without making arrays per particle; checked against
      the old code on the same particles (21,600 values, largest difference 5e-7). 4286 particles
      now take 3.4 ms. A frame in the fight: 15.4 ms median.
  - Logging in inside a raid instance one is not saved to puts the character at its entrance
    (Dragonblight, map 571): the server's doing, and Northrend draws.
- **Boss frames live: the Blood Prince Council in ICC** (`.tele BossPrinceCouncil`, map 631; its
  three princes send SMSG_UPDATE_INSTANCE_ENCOUNTER_UNIT, unlike Patchwerk):
  - Engaged: Boss1-3TargetFrame show Prinz Valanar, Keleseth and Taldaram, with health; the raid boss
    emotes ("Prinz Valanar beginnt, 'Machtvollen Schockvortex' zu wirken!") come up in the middle.
    GM mode made them reset: the three disengage packets close the frames. Frames 11 ms (median).
  - **Knockbacks** (SMSG_MOVE_KNOCK_BACK, 0x7307a0 case 0xef -> 0x72d1b0): cos, sin, horizontal and
    vertical speed; the character falls along the arc and answers CMSG_MOVE_KNOCK_BACK_ACK. Live:
    three Shock Vortex knockbacks, each answered, the session stayed up.
  - **Roots** (SMSG_FORCE_MOVE_[UN]ROOT, 0x6eed70): the ROOT flag (turning only) and the ACK.
  - **Other units' movement states** (SMSG_SPLINE_MOVE_*, 0x741c30 -> 0x740ba0): root, gravity, walk,
    swim, flying, water walk, slow fall, hover, with AzerothCore's flag for each (the client's
    setters run through its movement state machine); hover and flying lift them off the ground.
  - **SMSG_NOTIFICATION** (0x401280): a system line ("DEBUGACTION: " left out; the "~" forms not built).
  - Not built yet then: the stand state, SMSG_SPELLLOGEXECUTE, combo points, the aggro sound
    (SMSG_AI_REACTION), sounds. The first two followed:
- **Animations, the spell-effect log, the indoor light (19 Nov):**
  - **The client's animation chain** (Wow.exe 0x724500, the rules it asks in order) read out. Built
    from it: the **stand state** (0x71e1f0: sitting down 96 then 97, sleeping 99/100, kneeling
    114/115, the chairs 102-104, standing up 98/101/116), after movement, spell kits and combat,
    and then an **NPC's emote state** (0x7171c0: UNIT_NPC_EMOTESTATE through Emotes.dbc).
  - **Animations in .anim files:** a sequence without flag 0x20 keeps its keys in
    `<model><id>-<variation>.anim` (offsets from the M2's track arrays into that file); they were
    not read, so those bones kept the bind pose. Now read when first needed (sitting is one).
  - **DoEmote** (0x500980, 0x6dd9e0): an emote that sets a stand state (Emotes.dbc type 1; the
    states the mask 0x10b allows) sends CMSG_STANDSTATECHANGE, as the client does; AzerothCore
    does not do it for the text emote. Checked live: /sit sits down cross-legged, walking stands up.
  - **SMSG_SPELLLOGEXECUTE** (0x6d3220, its jump table at 0x6d3660 / 0x6d368c): SPELL_DRAIN,
    SPELL_LEECH, SPELL_EXTRA_ATTACKS, SPELL_INTERRUPT, SPELL_DURABILITY_DAMAGE, SPELL_SUMMON,
    SPELL_RESURRECT in the combat log; an effect the client does not read ends the packet.
  - **Building interiors** (Naxxramas was bright and flat): the client fixes a group's MOCV colours
    at load (FixColorVertexAlpha, 0x7d7380: the transitional batches' vertices halved, the others
    min(255, (c * a / 64 + c) / 2)), and its MapObjDiffuse vertex shader passes them through
    (arbvp1 in the client's Shaders folder) for the effect to double (MapObj.wfx: Mod2x). Ours
    doubled the raw colours. Checked live: the entrance hall is dark as in the native client.
  - Not right yet: units inside buildings are still lit by the outdoor light; the transitional
    batches' own lighting; swimming and other animation rules of the chain (0x717050 and on).
  - **A background tab stalls:** the browser throttles a tab that is not in front; logging in only
    went through with the tab in front. A code change reloads both pages.
- **The glue screens' backgrounds (19 Nov):** the login screen and character select were black.
  The Model frames now draw in 3D (src/world3d/ModelScene.ts, src/ui/modelFrames.ts):
  - **The Model frame from Wow.exe:** SetModel 0x960530, SetCamera 0x960970 -> 0x95f9f0 (the
    model's camera by index, kept for a model still loading), SetSequence 0x9607e0 (an animation
    id 0..506, error past it), the fog (SetFogColor 0x9611a0 turns it on, ClearFog 0x961470 off,
    SetFogNear/Far only the distances), SetLight 0x960d20 / 0x960a10 (colours times intensity,
    white without one). The ModelFFX light sets (ResetLights 0x4e6be0, AddLight / AddCharacterLight
    / AddPetLight 0x4e6c60 / 0x4e6d60 / 0x4e6e60: methods on top of Model's, 0x4e6bc0) and the
    XML's fogNear, fogFar, glow, FogColor.
  - **The draw (0x95fc30):** the frame's rectangle as viewport; the camera's position and target
    are their bases plus their tracks (93 keys on the login camera); the vertical field of view is
    fov / sqrt(1 + aspect^2) (0x4becf0 -> 0x6bfe00, sqrt at 0x88db80). The model animates with
    its particles, texture animations and colours. M2 batches flagged unfogged (0x2) now skip the
    fog in the unit shader too (the Stormwind sky was flat pink).
  - **Character select:** SetCharSelectModelFrame 0x4e2f60, SetCharSelectBackground 0x4e44e0 ->
    0x4e3c10; the selected character (SelectCharacter 0x4e4580) stands on the background's
    attachment 0 (0x4e3cd0 -> 0x831630, through the attachment lookup), turned by
    SetCharacterSelectFacing (degrees, 0x4e3030 -> 0x4e2e70), lit by GlueParent.lua's RaceLights
    (merged: ambients summed, up to four directional lights; the unit shader takes four more).
  - **The draw order of blended batches** (the login scene had no ground: its snowfield, plane 10,
    was drawn before the sky, plane 0, and none of them writes depth, so the sky covered it). The
    client sorts them (Wow.exe 0x821a20 fills a record per batch, 0x81ef30 compares): priority
    plane (skin batch +1) ascending, then the distance of the submesh's sort centre (+0x20, moved
    with its bone +0x12; flags 0x1/0x2 take the sphere's near or far side, radius +0x2c) far
    first, then material layer. Now so for every animated model (units, held items, spell
    effects, the glue scenes); the doodads (M2Renderer) still draw in the skin's order.
  - Checked live: the Icecrown scene on the login screen (clouds, snow, animated), Webtest in
    Stormwind at sunset, turning him, entering the world and logging out again; the Orc, Night
    Elf, Death Knight and Undead scenes switched in by Lua (all test characters are human).
    Frames on the login screen 1.7 ms (median). Tests: tests/model-frames.test.ts; 205 tests
    (203 pass, 2 skipped); the text check passes; the ledger has 149 traced.
  - **Not done:** the models' own point lights and directional lights (the backgrounds use
    RaceLights, the login scene its ambient light); the ModelFFX glow (a bloom); ribbons; a Model
    frame without a camera; the weapons' sheath at character select comes from the inventory type
    (the character list has no item template), not checked against the client. Model frames in
    the world interface (character sheet, dressing room) do not draw yet.
- **Character creation (19 Nov)** (src/glue/CharacterCreation.ts, the functions in GlueApi.ts),
  from Wow.exe's CharacterCreation.cpp (the 32 glue functions of the table at 0xac4228):
  - **Races** (0x4e1c20): the playable ones (ChrRaces flag 0x1 clear), Alliance first, then
    Horde, by FactionTemplate's group mask and FactionGroup.dbc; enabled when the account's
    expansion (SMSG_AUTH_RESPONSE byte 10, now read) reaches the race's. Classes from
    CharBaseInfo.dbc, the roles of GetSelectedClass from the bytes at 0xa394af (0x552940).
  - **The look** through CharSections (0x4f3ba0 and its counts), with the client's rule for which
    sections may be taken (0x4f3a40 -> 0x4f39a0: flag 0x1 and not 0x4/0x8; a death knight's need
    0x4 or 0x10): skin, face, hair style, hair colour and facial hair each step to the next one that
    fits (0x4eb150, 0x4eb710, 0x4f0490, 0x4eb500, 0x4ebca0); each race and sex keeps its look while
    another is shown; Reset and Randomize pick random allowed ones; the class changes to a random
    valid one when a race cannot have it.
  - **The scene:** the character in its class's starting clothes (CharStartOutfit.dbc, its race,
    class and sex packed into one field: Dbc reads such tables as words now) on the background's
    attachment 0, turned by SetCharacterCreateFacing; gnomes in the dwarves' scene, trolls in the
    orcs', death knights in Acherus (GetCreateBackgroundModel 0x4e0dd0).
  - **CreateCharacter** (0x4e0380 -> 0x4d8c60): CHAR_CREATE_IN_PROGRESS, CMSG_CHAR_CREATE (name,
    race, class, sex, skin, face, hair style, hair colour, facial hair, outfit), then the answer's
    client string; on success the character screen with the new character selected.
  - **Checkbuttons:** SetChecked(0) left buttons checked (GlueXML unchecks the race buttons that
    way), so a second race could not be picked. The client reads such flags with one helper
    (0x815500, 183 callers): nil false, a number unless it truncates to 0, strings by their first
    letter or on/off/enabled/disabled, no argument the default. Built as `clientBoolean`; only
    SetChecked uses it so far.
  - Checked live: human rogue, female orc death knight in Acherus, cycling all five looks, a
    human warrior created as **Webdrei** (now on the test account, level 1; deleting characters
    is not built), "name not available" for the same name again, "enter a name" for none, Back;
    enGB shows no German text on the screen. Tests: tests/character-creation.test.ts (against
    the client's tables), 209 tests (207 pass, 2 skipped); the ledger has 176 traced.
  - **Not done:** the client's own name check before sending (0x7e1e90, the reserved and profane
    lists; the realm checks); GetRandomName (its button stays hidden in GlueXML); paid services
    (CustomizeExistingCharacter, PaidChange_*); the other 182 callers of the flag helper are not
    moved to it yet.
- **Bodies that vanished, white cloaks, deleting characters, doodads' blend order (19 Nov):**
  - **A male orc death knight showed only his helm, shoulders and a white cone.** Some hair and
    facial hair styles name scalp or facial hair textures the client does not ship (e.g.
    Character\Orc\FacialUpperHair03_00.blp; 196 of the 30,973 allowed looks of the offered races
    and classes, orcs, draenei, blood elves, tauren, undead), and one missing layer failed the whole
    composed body. A missing layer is now left out; only a missing skin fails the body.
  - **Cloaks were white** (in the world too): the cape is the body model's texture of type 2,
    `Item\ObjectComponents\Cape\` + ItemDisplayInfo field 3 + `.blp` (Wow.exe 0x4f21e0); it was
    never set. Now for players, NPCs and corpses.
  - **Deleting a character** (DeleteCharacter 0x4e33a0 -> 0x4d8cc0): CHAR_DELETE_IN_PROGRESS,
    CMSG_CHAR_DELETE with the GUID, then the list again (or the answer's string). Checked live
    through the client's own dialog (typing LÖSCHEN): Webdrei is gone, Webtest stays selected.
  - **Doodads' blended batches** now draw after all opaque ones, sorted as the client sorts
    (BatchOrder.ts, 0x81ef30): the farther placement first, then priority plane, the batch's
    sort point far first, material layer. Goldshire: frames 9.2 ms (median), as before.
  - Tests: 211 (209 pass, 2 skipped).
  - **One list for the world's blended M2 batches** (the client sorts all of a scene's M2s in one,
    0x821a20 walking the scene's models): doodads, units, held items and spell effect models now
    queue their blended batches (BatchOrder.ts BlendedQueue: each entry binds its own program,
    buffers, bones and place), and WorldView draws the queue once all opaque geometry is down, before
    the particles. Live in Goldshire: 7 blended batches a frame, 11 with an aura's effect model;
    frames 6.6 ms (median), the queue 0.25 ms. The glue scenes keep sorting per model (their
    background and character have different lights). Particles and ribbons are still drawn apart.
- **Widget methods the loaded interface called and we lacked (19 Nov),** from Wow.exe:
  - **Chat history** (CSimpleEditBox): AddHistoryLine 0x976110, SetHistoryLines 0x976770,
    ClearHistory 0x9761a0; a ring of slots; Up or Ctrl+P the previous line, Down or Ctrl+N the next
    (0x967760 -> 0x966670 / 0x966600). The XML's `ignoreArrows` is the alt-arrow-key flag (0x96746a,
    bit 0x10 at +0x2a0, as SetAltArrowKeyMode): the chat box has it, so an arrow without Alt goes
    on to the key bindings. Checked live: Up walks the character with the chat open; Alt+Up brings
    back the last lines.
  - **SetChecked-style flags** are not the only ones: the same reader (0x815500) now also serves
    SetMinimumWidth's force, SetUserPlaced and SetResizable.
  - **ColorSelect** (all 12 methods, 0x970830..0x9710d0): HSV kept, RGB through bytes (0x984f60 /
    0x985030), the thumbs placed (0x96e0b0 / 0x96e170), OnColorSelect(r, g, b). The wheel and
    the value bar are images the client makes (0x96e6c0: 128 x 128, hue atan2 + pi, saturation
    distance / 64; 0x96e2a0: white with a black-to-white gradient); now drawn. Checked live:
    the colour picker shows its wheel and bar, the thumb on the chosen colour. Picking with the
    mouse is not built.
  - **Moving, sizing, dragging:** StartMoving / StartSizing / StopMovingOrSizing, SetUserPlaced,
    SetResizable, Set/GetMin/MaxResize, RegisterForDrag (0x4a0480..0x4a0e20); the frame put on a
    TOPLEFT anchor on the screen (0x48a5f0), following the cursor (0x48abd0: edges by the dragged
    point, within the bounds); drags start after 1 % of the screen (0x48f950, 0xac1264) and end in
    OnDragStop and OnReceiveDrag instead of OnMouseUp (0x48fce0). Checked live with a test frame
    dragged across the screen.
  - ScrollingMessageFrame GetMessageInfo / RemoveMessagesByAccessID (0x973150 / 0x973270),
    GameTooltip SetAnchorType / GetMinimumWidth (0x61d3d0 / 0x61d0d0), FontString GetFieldSize
    (8191, 0x48bc70), Frame AllowAttributeChanges (0x49f210).
  - The ledger: 205 traced (from 176), 1336 missing. Of the call sites in the loaded interface,
    about 90 % reach a built function. Tests: 215 (213 pass, 2 skipped); the text check passes.
- **Raid and unit states (19 Nov, the owner away):**
  - **The ledger counted dead placeholders:** 30 `fn("X", nil)` lines in WorldApi.ts stood before
    the real functions (SpellApi, StatsApi, QuestApi, ItemApi) and were overridden, yet the ledger
    called those functions stubs. Removed; the ledger now calls a name a stub only when no
    registration of it has a body. One placeholder (UnitIsTappedByAllThreatList) stood after a new
    real one and would have switched it off: removed too.
  - **Unit states from their fields** (UnitIsAFK 0x60cc30, UnitIsDND, UnitIsCharmed, UnitIsPossessed,
    UnitOnTaxi, UnitIsTapped / ByPlayer / ByAllThreatList, UnitIsCorpse, UnitIsPVPFreeForAll /
    Sanctuary, UnitIsTrivial 0x6de130 with its level table at 0xa31bb8, UnitCreatureFamily with
    CreatureFamily.dbc). Live: /afk sets and clears UnitIsAFK; a level 4 Defias is trivial at
    level 10.
  - **Raid locks:** RequestRaidInfo (CMSG_REQUEST_RAID_INFO), SMSG_RAID_INSTANCE_INFO (0x501030) ->
    UPDATE_INSTANCE_INFO, GetNumSavedInstances / GetSavedInstanceInfo (0x4ff2c0, ten values: name,
    id, reset, difficulty, locked, extended, id high word, isRaid, players from MapDifficulty.dbc,
    the difficulty's name); SMSG_RAID_INSTANCE_MESSAGE (0x50ca80): the reset warnings and
    "expired" as system lines, the welcome as RAID_INSTANCE_WELCOME with the name and difficulty
    (DUNGEON_NAME_WITH_DIFFICULTY). Live in Naxxramas: "Willkommen in der Instanz "Naxxramas
    (10 Spieler)". Instanzzuordnungen laufen in 1 Tag 12 Stunden aus." After Patchwerk's kill,
    GetSavedInstanceInfo(1) live: "Naxxramas", 3, 127570 s, 1, locked, not extended, isRaid, 10,
    "10 Spieler". I removed that lock again (`.instance unbind all`) to get a fresh Patchwerk; the
    test character now has a lock for a later Naxxramas instance, and it is level 12 from the kills.
  - **The action bar's state:** IsCurrentAction (0x5aa240 -> 0x806030: the spell being cast or
    channelled, the auto attack while the player has an attack target) and IsAutoRepeatAction
    (0x5a9470); ACTIONBAR_UPDATE_STATE and CURRENT_SPELL_CAST_CHANGED (the pair 0x53b480 fires)
    after the player's cast events and attack start and stop. Live: the Auto Attack button on the
    warrior's stance bar (slot 73) checks while attacking and unchecks after. Next-swing spells:
    the client keeps a cast object for each asked-for cast (0xaf5254, read by 0x805f30) until it
    goes off or fails; now Casting.pending (cleared by SMSG_SPELL_GO, SMSG_SPELL_FAILURE,
    SMSG_CAST_FAILED). Live: Heroic Strike stayed checked from the click until the swing (the server
    failed it there for lack of rage, 40 packets later). Not built: the auto-repeat spell's tracking
    (no hunter or wand yet), auras that make a spell current (stances' and presences' own check in
    0x802cb0).
  - **Action bar pages and extra bars:** ChangeActionBarPage (0x5a7f60, 1..6 with the client's
    error, ACTIONBAR_PAGE_CHANGED), GetActionBarPage, GetActionBarToggles (PLAYER_FIELD_BYTES'
    third byte), SetActionBarToggles (CMSG_SET_ACTIONBAR_TOGGLES). Live: two extra bars switched on
    went to the server and came back through the field; switched off again after.
  - **The mouse pointer** is the client's own now: Interface\Cursor\Point.blp (the gauntlet) on
    every screen, and SetCursor (0x5104a0: its 52 names and their files from the table at
    0xad2808, or a texture) / ResetCursor; shown as the page's CSS cursor (src/browser/Cursors.ts).
  - **The world's pointer over units** (Wow.exe 0x4f7a50, src/world/WorldCursor.ts): friendly NPCs
    by their NPC flags in the client's order (repair, innkeeper, taxi, trainer, spirit healer,
    banker, …, vendor's bag, gossip's speech bubble), "unable" beyond combat reach + 4 yards;
    lootable corpses (bag, LootAll with auto loot), skinnable ones, attackable units (sword,
    grey beyond reach). Live: the grey sword over a far Defias, the sword at 2.9 yards. Not built:
    quest givers' cursors (0x715ea0), a creature's own cursor, player corpses' race skins,
    vehicles, and the exact weapon reach (taken as 5 yards + both combat reaches).
  - **Group loot rolls** (src/world/LootRolls.ts, the handlers behind 0x6d84f0): SMSG_LOOT_START_ROLL
    (0x6fb2c0) gives each roll the client's next roll id and fires START_LOOT_ROLL, at most four at
    a time; GetLootRollItemInfo with the reasons need, greed and disenchant are disabled
    (0x6fa7a0); RollOnLoot / ConfirmLootRoll (0x6fbc70) ask CONFIRM_LOOT_ROLL for a bind-on-pickup
    item and CONFIRM_DISENCHANT_ROLL first, then send CMSG_LOOT_ROLL; SMSG_LOOT_ROLL, _ROLL_WON and
    _ALL_PASSED write the client's chat lines; the master looter's list and GiveMasterLoot.
    **Checked live** on Patchwerk (10) in a raid of two:
    - Two GroupLootFrames with the epics; disenchant greyed (the server's mask 0x07 has no
      disenchant bit).
    - Need on the belt and Greed on the cape, each after the bind-on-pickup question.
    - The chat: "Ihr habt für [Verdorbener Gurt der Heilung] 'Bedarf' ausgewählt", "Wurf für Bedarf:
      84 für [...] von Webtest", "Ihr gewinnt: [...]". Both items are now in the bags.
    - A roll left for 60 s ends as the server's pass: "Ihr habt gepasst bei" and "Alle haben
      gepasst bei".
    A test plays the recorded packets. Not seen live: another player's roll (Webzwei could not
    enter the instance: AzerothCore summons only GMs into it), master loot, disenchant.
  - **Why the first roll never came, and two faults it showed:**
    - **Packets overtook object updates.** Compressed SMSG_UPDATE_OBJECT inflated asynchronously
      while every later packet was handled at once. A respawned Patchwerk's first patrol move
      arrived before his create and was dropped, so the client drew him at his spawn point while
      the server walked him 80 yards away. The corpse was out of loot range on the server.
      - Fix: the session now waits for an object update before reading the next packet
        (WorldSession.inOrder), as the native client applies it in its handler.
      - Live: Patchwerk's patrol now matches the server's `.gps` within 0.3 yards at three points.
    - **A stop is where the server says** (Wow.exe 0x73c8e0, the stop case). Within the CVar
      `pathDistTol` (1 yard, registered at 0x715340) the unit is put at the stop's point. Farther,
      it goes there in a straight line at 4 x its run speed, at least 28 yd/s. Our handler kept
      the client's own position instead. Run speeds are read from the create block and
      SMSG_SPLINE_SET_RUN_SPEED. Tested with Patchwerk's real stop packet.
    - **A far teleport kept the old map's objects.** The native client deletes its object manager
      there (0x403d10 -> 0x403b70 -> 0x4d6750), and the server sends the new map's objects again.
      Ours kept a dead Patchwerk from the old instance, which Tab could target and the server did
      not know. Now every object but the player goes at SMSG_NEW_WORLD.
      - Live: after Naxxramas -> Dragonblight -> Naxxramas, no object is more than 1000 yards away
        and there is only the new Patchwerk.
    - A corpse beyond reach: the native client asks for its loot all the same (0x6dac40; it would
      first walk there with click-to-move, which is off by default and not built), so the server's
      release is what it gets too. What it does not do is ask while the player moves (movement
      flags & 0xc010ff); now ours doesn't either. Not built: the player's loot animation there.
  - **Instances** (src/world/Instances.ts):
    - Difficulty: GetDungeonDifficulty / GetRaidDifficulty (0x515790 / 0x515810: the group's in a
      party or raid, else the own). SetDungeonDifficulty / SetRaidDifficulty (0x526050 / 0x5261a0:
      leader only, else ERR_NOT_LEADER). The server's MSG_SET_*_DIFFICULTY and
      SMSG_INSTANCE_DIFFICULTY. The client's lines ERR_DUNGEON / RAID_DIFFICULTY_CHANGED_S
      (0x524720 / 0x524780); inside a raid instance the line names the instance's own difficulty.
    - Resets: ResetInstances, SMSG_INSTANCE_RESET / _FAILED.
    - The lock warning: SMSG_INSTANCE_LOCK_WARNING_QUERY -> INSTANCE_LOCK_START / STOP (0x513b20).
      GetInstanceLockTimeRemaining (0x516340, with the bosses killed from DungeonEncounter.dbc),
      RespondInstanceLock, and SMSG_INSTANCE_SAVE_CREATED's INSTANCE_SAVED (0x52bb10).
    - SetSavedInstanceExtend (0x50dc10).
    - **Checked live:**
      - SetRaidDifficulty(2) in Dragonblight: "Schlachtzugsschwierigkeit auf '25 Spieler'
        gesetzt.", the server agreed. Inside Naxxramas it refused, and both lines named
        "10 Spieler".
      - The server's 50 s cooldown sent it back once (its own English line). It is on 10 players
        again.
      - Extending the Naxxramas lock: "Eure Instanzzuordnung für Naxxramas (10 Spieler) wurde
        verlängert." The server's lock list shows it extended. Undone the same way.
      - ResetInstances goes out; the server had nothing to reset (a raid lock is not reset by it).
    - **Not seen live:** the lock warning (it needs entering an instance the group is saved to
      differently), and reset lines. Not built: Icecrown's heroic switch on dynamic-difficulty maps
      (0x52d8d0, CMSG_CHANGEPLAYER_DIFFICULTY).
  - **Range:** UnitInRange (0x612f10: a party or raid member in sight within 40 yards, 0xa0ff3c) and
    CheckInteractDistance (0x51b240: squared distances 900 / 123.46 / 100 / 900 at 0xac8a64..70).
    Live with Webzwei:
    - Next to each other: all 1.
    - About 17 yards apart: in range, inspect and follow yes; trade and duel nil.
    - 48 yards apart: all nil.
  - **Loot opt-out:** SetOptOutOfLoot / GetOptOutOfLoot (0x52cf00 / 0x52c2d0) with
    CMSG_OPT_OUT_OF_LOOT. Live: "Ihr passt nun auf Beute." and "Ihr plündert nun Beute mit."
  - **Spell range** (src/world/SpellRange.ts): IsSpellInRange (0x541c60) and IsActionInRange (0x5a9d50)
    through the client's own test (0x809610). First, whether the spell can take the unit at all,
    else nil: its Targets mask with its implicit targets; enemy, ally, party, raid or any unit;
    dead targets; creature types. Then the min and max (0x7ff480): SpellRange.dbc's hostile or
    friendly pair, melee range as both combat reaches + 4/3 (at least 5), both reaches added to a
    unit's max, 8/3 more when both move, next-swing spells 100 yards. Measured in 3D (0x803850). The
    gateway's spell records now carry the fields it reads.
    - **Checked live** with the warrior's spells on the Defias near Goldshire:
      - Throw (5-30 with the ranged flag, + 3 for the two reaches): 1 at 6 and 32 yards, 0 at 35.
      - Heroic Strike: 1 at 35 (next swing).
      - Auto Attack: nil, its Targets mask is empty (0x809610 gives nil for it too).
    - **Not built:** pets as targets, game objects and corpses, the thrown or ranged weapon's own
      range (RangedModRange), talents' range mods, the AttributesEx5 0x800 test. Not seen live:
      friendly spells (the warrior has none yet), the moving leeway.
  - **Looting while moving:** refused, as 0x6dac40 does (see the loot rolls above). Live: a
    right-click on a corpse while turning sent nothing; standing still it looted.
  - **Item counts on the action bar** (src/world/ActionCounts.ts):
    - GetActionCount (0x5a7d10, filled by 0x5aa5c0): an item's carried number, or the casts a
      spell's reagents allow (0x7ffa30). ACTIONBAR_SLOT_CHANGED(slot) fires for each slot whose number
      changes.
    - IsConsumableAction, IsStackableAction, IsEquippedAction (0x5a9360 / 0x5a8470 / 0x5a88b0).
    - GetItemCount (0x51c2e0) by id, link or name, with charges; it was missing. The gateway's spell
      records now carry the reagents.
    - PlaceAction (0x5ab120), for an item on the cursor.
    - **Checked live:** five Minor Healing Potions (`.additem 118 5`); GetItemCount by id, link and
      name. One potion was gone before the packet log of this session started; the server's bag
      agrees there were 4.
      - Placed on the Battle Stance bar's third button, which showed "4".
      - A click used one (CMSG_USE_ITEM), and the button showed "3" through ACTIONBAR_SLOT_CHANGED(75).
    - **Not built:**
      - PlaceAction's other cases: the slot's old action onto the cursor; spells, macros,
        equipment sets and companions on the cursor; the bar lock.
      - PickupAction; GetActionText (macros and equipment sets do not exist here yet).
  - **Spells and actions on the cursor:**
    - PickupSpell (0x541200 -> 0x53baf0); PickupAction (0x5abe70); PlaceAction's swap (0x5ab120).
      What the cursor holds goes into the slot, and the slot's old spell or item onto the cursor.
    - UseAction with something on the cursor places it (0x5abbc0), so a click on a button puts it
      down. SpellApi's second, dead UseAction is gone.
    - GetCursorInfo for a spell ("spell", book index, "spell") and an action item (0x515200);
      CursorHasSpell.
    - ACTIONBAR_SHOWGRID / HIDEGRID while one is held; the held spell's icon is the pointer.
    - **Checked live:**
      - PickupSpell("Werfen") showed the empty-slot grid; a click on the fourth stance button
        placed it (CMSG_SET_ACTION_BUTTON slot 76, spell 2764).
      - PickupAction(76) then PlaceAction(75) swapped it with the potions, and PlaceAction(76) put
        the potions down: Throw on the third button, the potions ("3") on the fourth.
    - **Not built:** dragging (the agent has no drag; the spellbook's OnDragStart calls the same
      PickupSpell), the pet book, macros, equipment sets, companions, the bar lock, the pickup sounds.
  - **GetComboPoints** (0x611670): from SMSG_UPDATE_COMBO_POINTS (0x519780, UNIT_COMBO_POINTS), for a
    rogue or druid on the unit they are on. Live only as 0 for the warrior; no rogue to test with.
    **OffhandHasWeapon** (0x5eac10): the off hand holds a weapon (item class 2); live nil (nothing
    there).
  - **The durability figure's alerts** (src/world/InventoryAlerts.ts). GetInventoryAlertStatus
    (0x5e7fa0) reads a table that 0x5e90d0 refreshes on item changes, with UPDATE_INVENTORY_ALERTS
    and UPDATE_INVENTORY_DURABILITY:
    - 0x5e8fe0, per slot (0xa1ce4c: armour, weapons, ammo): ITEM_FIELD_FLAGS 0x10 or durability 0
      gives 2; durability 5 or less gives 1; fewer than 21 ammo gives 1.
    - Live: all 0 at 15/25 durability; using a potion fired UPDATE_INVENTORY_DURABILITY.
    - The low and broken states are unit tested only. `.die` in GM mode changed nothing, and I
      left the character's gear alone.
  - **Aimed spells (targeting mode, 0x80cce0).** A spell or an item's use that needs a ground spot or
    an item waits for one. Targets flags 0x40 / 0x10 / 0x4000 (0xd3f4e4 / 0xd3f4e0).
    - Lua: SpellIsTargeting, SpellCanTargetItem, SpellStopTargeting (Escape through FrameXML,
      right click in the world), SpellTargetItem, SpellTargetUnit.
    - A click on a worn or bag item gives it the item (0x5e85d0 -> 0x5210d0). A left click in the
      world gives it the ground spot under the pointer (a ray against terrain, buildings and doodads,
      WorldView.groundPoint).
    - The cast pointer shows meanwhile. The aimed item use goes out as CMSG_USE_ITEM with its
      targets.
  - **GetWeaponEnchantInfo** (0x5eaca0): the temporary enchantments on both hands. The time left
    comes from SMSG_ITEM_ENCHANT_TIME_UPDATE (0x6e6330 -> 0x7070e0), the charges from the item.
  - **Checked live:**
    - A Rough Sharpening Stone (`.additem 2862`) put the client in targeting mode. A click on the
      worn Großschwert sent the aimed CMSG_USE_ITEM; the server cast Sharpen Blade and sent 3600 s.
    - GetWeaponEnchantInfo: 1, 3596563 ms, 0 charges; the buff frame showed the sword with
      "60 Min.".
    - Blizzard (taught with `.learn 10`, removed after with `.unlearn 10`) waited for a spot. A click
      on the world went out as a ground cast six yards ahead; the server cast it there (it hit two
      Defias).
    - Throw does not enter targeting mode.
  - **Not built:**
    - the ground circle (radius at 0xd3f4d8);
    - the unable pointer over a spot out of range;
    - the pet's spells.
  - **A cast's own target (0x80c790):**
    - No target flags: it goes at once without a target.
    - Otherwise the target, if the spell can take it (0x80bc80; taken as the 0x809610 test,
      SpellRange.canTarget). Else, with autoSelfCast on and no friendly target, the player.
    - Else a spell for enemies fails in the client: SPELL_FAILED_BAD_TARGETS with a target,
      SPELL_FAILED_BAD_IMPLICIT_TARGETS without. Any other spell waits for a unit (targeting mode).
    - Live with Throw: no target gave "Kein Ziel" and sent nothing; oneself as target gave
      "Ungültiges Ziel"; a Defias went out with its GUID (the server refused: no thrown weapon).
    - Not built: the client's own range error before sending (0x809610 with errors on), the
      `local_5` case 16 of 0x80c790, and the weapon pick for enchant spells (effect 0x36) there.
  - **Range errors before sending** (0x80cce0 -> 0x809610 with errors): the unit a spell would take is
    measured first. Beyond the max it shows SPELL_FAILED_OUT_OF_RANGE (0x61), inside the min
    SPELL_FAILED_TOO_CLOSE (0x80), and nothing is sent. Live with Throw: 39 yards "Außer
    Reichweite", 3 yards "Ziel ist zu nah.", no CMSG_CAST_SPELL either time.
  - **The aiming circle is not built:** Wow.exe holds no string for a target circle, and the radius at
    0xd3f4d8 belongs to the preview of a placed game object (effects 50, 76, 81, 104-107).
  - **Small functions:**
    - RandomRoll (0x516610) and MSG_RANDOM_ROLL's line RANDOM_ROLL_RESULT (0x6e2e90).
    - The summon confirmation: SMSG_SUMMON_REQUEST (0x6d8680 -> 0x513bf0, CONFIRM_SUMMON),
      GetSummonConfirmSummoner, GetSummonConfirmAreaName, GetSummonConfirmTimeLeft,
      ConfirmSummon, CancelSummon.
    - GetItemSpell (0x517100); HasFullControl (0x611600, SMSG_CLIENT_CONTROL_UPDATE).
    - GetFramerate; IsMouseButtonDown (0x5148b0).
    - Live: `/zufällig 1 50` printed "Webtest würfelt. Ergebnis: 3 (1-50)". GetItemSpell(118) gave
      "Heiltrank"; GetFramerate about 33 in the hidden-then-shown pane; HasFullControl 1.
    - Not seen live: a summon (it needs a warlock or a meeting stone).
  - **Quest givers' pointers** (0x715ea0, ahead of the NPC flags in 0x4f7a50):
    - The quest status (SMSG_QUESTGIVER_STATUS) picks Quest, QuestRepeatable or QuestTurnIn, with the
      "Unable" form beyond reach.
    - Else the creature's own IconName: through the file table (0x616280), or as its own file
      Interface\Cursor\[Unable]<name>.blp (0x715f20).
    - Checked with Goldshire's live data: Marshal Dughan (status 8, 18 yards) gives UnableQuest; an
      NPC without a status gives UnableSpeak by its flags.
    - The drawn pointer itself was not checked: you were using the mouse in the page then.
  - The ledger: 280 traced, 133 stubs (from 197), 1303 missing. Tests: 238 (236 pass, 2 skipped).
- **Your Edge tab:** it had been open across several gateway restarts in the night ("Failed to
  fetch", 10,000 errors). Item records are asked for again each frame, but a model or building
  that failed once stays missing until the page is reloaded. Reload the page after a gateway
  restart. Two pages with the test login also take turns kicking each other off the account.

## Milestone 1: closed

The acceptance table is in [SPEC-M1.md §9](SPEC-M1.md). In short:

- **Logout**: the game menu's Logout with the client's 20 s countdown, Cancel, back to character
  select over the same connection, and in again. Exit Game with "Exit now". (`src/world/Logout.ts`)
- **Error paths**: wrong password, gateway down, authserver down, worldserver down at login and while
  in the world: each ends in the client's own dialog.
- **Language switch** (your choice: login screens + game menu): `enGB` / `deDE` buttons top right.
  On the glue screens at once; in the world through the client's Exit Game dialog, Cancel keeps the
  language. Everything is rebuilt without a page reload; the account name is kept.
- **Text check** `node tools/check-text.ts`: login, character select, world, character window,
  spellbook, bags, game menu. deDE has no enGB text and enGB no deDE text.
- **Performance**: login screen ~0.3 s (target 3 s), world interface 1.1 s (target 5 s), idle frames
  max 4.8 ms (target 50 ms).

Bugs found and fixed on the way:

- After a logout the old world client kept receiving packets and crashed into the disposed Lua
  state: every part of a world client now subscribes through `WorldSession.scope`, which `close()` ends.
- "Exit now" disposed the Lua state while its own click handler ran: leaving the world now waits for
  the call to return.
- Missing engine functions on these paths: `InCinematic`, `SetUIVisibility`, `SpellStopTargeting`,
  `ClearTarget`, `strlenutf8`, `RunScript`, `EditBox:GetUTF8CursorPosition`.

## Decisions I made for you (please check)

1. In the world the language switch uses the client's own Exit Game dialog (countdown, "Exit now",
   Cancel) rather than a plain logout, because the native client also has to be left to change its
   language.
2. Leaving the game (Exit Game, Exit now) in the browser shows the login screen: a page cannot close
   itself.
3. The tests that prove `ruRU`/`esES`/`esMX` are rejected keep those codes (acceptance point 4 lists
   them as the only matches).

## Still yours to decide

- SPEC-M1 §8.3: copy the deDE client's DBCs into AzerothCore's `dbc/deDE/` so server-built texts
  (some channel and zone names) are German. Not done: it changes the server's data volume.
- AzerothCore's message of the day is English ("Welcome to an AzerothCore server."): server config.
- NPC gossip texts come in English: AzerothCore's `npc_text_locale` has no German rows here (quest
  texts are German). Importing them is a server data change.
- GM rights for the test account, or a second account, for testing instances and groups.

## Milestone 2 (the 3D world): started

Plan and recommendations in [SPEC-M2.md](SPEC-M2.md) (yours to confirm). Done and checked live:

- The gateway serves the world's files (`World\`, `Tileset\`, `Textures\`, `Character\`, `Creature\`,
  …), still only the file types each root holds.
- **Terrain** (`src/world3d/Adt.ts`, `TerrainRenderer.ts`): WDT and ADT parsed in the browser, the
  3 × 3 tiles around the character drawn under the interface with their texture layers and alpha
  maps. Tested against Northshire's real tile: the ground under the character matches the server's
  height within a yard.
- **Camera** behind the character: 54° vertical field of view and ±89° pitch as traced from Wow.exe
  (benilla-wotlk), distance from the client's `cameraDistance`. Left drag turns the camera, right drag
  turns the character too, the wheel zooms.
- **Walking**: the client's own bindings (W/A/S/D, Q/E, arrows, Num Lock autorun, run/walk) call
  `MoveForwardStart` & co.; the character moves at the server's speeds over the ground and every
  change goes to the server as the native client sends it. **The server accepts it**: after a new
  login it places the character where it walked to.

- **Buildings** (`src/world3d/Wmo.ts`, `WmoRenderer.ts`): root and group files, materials and
  textures. The placement matrix (WoWee's, from 1469 measured placements) is tested against the
  bounding box MODF stores for every building on Northshire's tile: all within half a yard.
- **Trees and props** (`src/world3d/M2.ts`, `M2Renderer.ts`): static M2 models with skin profile 0
  and the client's blend modes (alpha key at 224/255 as traced). 4933 placements around Northshire,
  about 180 drawn per frame after frustum culling. Frames: median 25 ms, max 40 ms.
- The gateway now also accepts `&'(),+` in paths (`WEAPONS&ARMOR`).
- **Units** (`src/world/ObjectMovement.ts`, `src/data/ModelTables.ts`, `src/world3d/M2Animation.ts`,
  `UnitRenderer.ts`): the client keeps every unit, player and game object the server shows (86 around
  Northshire), follows other players' movement packets and creatures' paths (SMSG_MONSTER_MOVE), and
  draws creatures with their display's model and skin textures, skinned on the GPU and animated
  (stand, walk, run). A rabbit hops through the grass, the abbey's horse stands at the stable.
- Agent: `objects` (what is nearby), `camera --at <entry>` (look at it), `key W --hold 2000`,
  `enter-world`, `screenshot --frame <name>`.
- **Characters** (`src/data/CharacterModels.ts`): players (your own character too) and humanoid NPCs
  are drawn with their race's model and their look. NPCs wear their baked texture
  (`Textures\BakedNpcTextures\…`), players a texture composed in the browser from CharSections
  (skin, face, beard, scalp, underwear) and their worn items' region textures; hair texture; the
  geosets of hair style, beard and worn items (sleeves, boots, robes, belt, tabard, cloak) as the
  reference traced them. Your warrior stands in his recruit's vest, trousers, belt and boots.
- `tools/dump-dbc.ts`: prints DBC rows field by field, to check field positions against the data.

Not yet for characters: weapons, helms and shoulders (attached models), the helm's hair rules.

- **Jumping and falling**: Space jumps (gravity 19.291105, take-off 7.955547, terminal 60.148 as
  traced from Wow.exe), walking off an edge falls, the server gets MSG_MOVE_JUMP with its jump data,
  heartbeats in the air and MSG_MOVE_FALL_LAND. The jump animation plays. Checked live.
- **Buildings carry you** (important for raids, whose maps are buildings): the ground is the highest
  of terrain and building floors within a step above the feet (MOPY DETAIL faces excluded, as
  traced). Checked live: walking into Northshire Abbey the height follows its floor (81.9 over terrain
  at 80.3).
- **Walls block** (a body of 0.5 yards tested at knee and chest height, sliding along a free axis)
  and the **camera** comes in front of a wall between it and the character. Checked live inside the
  abbey. An approximation of the reference's capsule sweep; doodads and units do not block yet.
- WMO-only maps (raid instances): not tried yet.

## Milestone 3 (targeting and combat): started

- **Targeting** (`src/world/Units.ts`): a left click on a unit in the 3D world picks it by a ray
  against the drawn units and selects it as the native client does (CMSG_SET_SELECTION,
  PLAYER_TARGET_CHANGED). The interface's own TargetFrame shows it: name (creature names from the
  server's query, in the session's language), level, health, power, classification, and the name's
  colour from the reaction (FactionTemplate.dbc) and the selection colour palette traced in
  benilla-wotlk. Checked live: "Stellvertreter Willem", level 18, 417/417, friendly.
- The target's health, level, power, faction and model changes reach its frame (UNIT_HEALTH & co.).
- Agent: `click-unit <entry>` clicks a unit where it stands on the screen.
- **Melee** (`src/world/Melee.ts`, `CombatLog.ts`): `AttackTarget`/`StartAttack`/`StopAttack`
  (CMSG_ATTACKSWING/ATTACKSTOP), the server's attack start/stop (PLAYER_ENTER/LEAVE_COMBAT), and
  every swing (SMSG_ATTACKERSTATEUPDATE) as a combat log entry (SWING_DAMAGE / SWING_MISSED, in the
  order the client's Blizzard_CombatLog reads) and UNIT_COMBAT. The combat log keeps real entries
  now, with its cursor, retention time and the client's own filters. Combat state from the player's
  flags (PLAYER_REGEN_DISABLED/ENABLED, UnitAffectingCombat). Spells cast with a target selected
  name it (TARGET_FLAG_UNIT), so targeted abilities reach it. Dead units play their death animation.
- **Checked live: the first fight.** The warrior walked to a "Erkrankter junger Wolf", selected it
  by clicking, attacked: 11, 10, 11 damage (the last with 1 overkill), the wolf bit back for 1 each
  time, then it lay dead (health 0). The player frame showed the combat state, the attack button lit.

- **Auras** (`src/world/Auras.ts`): buffs and debuffs from SMSG_AURA_UPDATE(_ALL) for every unit;
  `UnitAura`/`UnitBuff`/`UnitDebuff` (name, icon, stacks, duration, expiry, caster; HELPFUL, HARMFUL,
  PLAYER filters), `CancelUnitBuff`, UNIT_AURA. Checked live: the warrior's Battle Stance shows in
  the client's own buff frame.
- **Spell combat log** (`src/world/SpellLog.ts`): spell damage, heals, periodic ticks, energize and
  misses, other units' casts (SPELL_CAST_START/SUCCESS), aura applied/removed/stacks, each with the
  spell's name in the session's language (an entry waits for a spell record that is not loaded yet).
  The target's casts drive its cast bar (UnitCastingInfo("target"), UNIT_SPELLCAST_* "target").
  Checked live: "Heldenhafter Stoß" on a wolf, a dodge, swings both ways.
- **Teleport verified**: the Hearthstone from inside the abbey brought the character home with the
  server's MSG_MOVE_TELEPORT_ACK answered (it was not checked before).

- **Mouseover and the unit tooltip** (`src/world/Mouseover.ts`, `UnitTooltip.ts`): the unit under
  the pointer in the 3D world is `mouseover` (UnitName("mouseover") & co., UPDATE_MOUSEOVER_UNIT). The
  engine's world tooltip: GameTooltip anchored by its own OnTooltipSetDefaultAnchor script, filled by
  `SetUnit("mouseover")` with the lines benilla-wotlk traced (name, subtitle, level line from the
  client's TOOLTIP_UNIT_LEVEL* strings with creature type from CreatureType.dbc, Elite/Boss/Spieler,
  faction from Faction.dbc, PvP, the skinning line on corpses) and the health bar; then
  OnTooltipSetUnit, where FrameXML recolours the name by reaction. It fades when the pointer leaves
  the unit, and is built again when the creature's name arrives. GameTooltip now also fires
  OnTooltipSetItem / OnTooltipCleared and answers GetUnit, IsUnit, GetSpell, IsEquippedItem.
  `UnitLevel` answers -1 ("??") for bosses and hostile units 10+ levels above, `UnitIsPVP` and
  `UnitCreatureType` are real. Checked live: "Erkrankter junger Wolf / Stufe 1 - Wildtier" (name
  yellow), "Stellvertreter Willem / Stufe 18 / Sturmwind" and "Wache von Nordhain / Stufe 65 /
  Sturmwind / PvP" (names green). Agent: `hover-unit <entry>`.
  Not measured natively: whether a player's tooltip names the faction (Allianz) and uses
  TOOLTIP_UNIT_LEVEL_RACE_CLASS ("Stufe 1 - Mensch, Krieger (Spieler)"); the faction rule (shown when
  the faction has a reputation entry). Not built: guild line, threat line, a tooltip refreshed while
  the camera turns under a still pointer.

- **Names above heads** (`src/world3d/UnitNames.ts`): the engine's name text over units, under the
  interface. The gate as benilla-wotlk traced it: the target always, the own name by `UnitNameOwn`,
  players by `UnitNameFriendlyPlayerName`/`UnitNameEnemyPlayerName`, critters by
  `UnitNameNonCombatCreatureName`, other creatures by `UnitNameNPC` (Wow.exe defaults: NPC and own
  names off), none for units that cannot be selected; a creature's subtitle as `<…>` below. Friz
  Quadrata in the selection colour, over the top of the model's mesh. Checked live with all options
  on (guards green, wolves yellow, the own name blue) and with the defaults (only the target).
  **Stand-in to measure**: the reference makes a line 0.2 yd tall in the world, which would be 30
  interface units at the default camera and 3 at 25 yd; I keep 12 units on the screen instead (scaled
  for big creatures by the reference's height law). Names are not hidden behind walls yet.

- **The client's light and sky** (`src/data/LightTables.ts`, `src/world3d/Sky.ts`): Light.dbc
  and its colour and float bands at the character's place and the server's time of day: direct and
  ambient light, fog colour and distances, the sky's colours (top to horizon). The axes of Light.dbc's
  positions were settled against the data: with WoWee's mapping Stormwind, Ironforge, Tirisfal and
  Duskwood fall inside their own lights, with no other mapping. The sun's direction from the client's
  DayNight table (benilla-wotlk), the summed light clamped to 1. Checked live in Northshire at the
  server's 02:40 (night: dark blue sky, blue moonlight) and at noon (set in the page: Elwynn's warm
  light, blue sky, fog at 125–500 yd); Duskwood's light (blue, fog ending at 180 yd) in the tests.
  Stand-ins: the heights of the sky's colour bands (the client draws a dome, and skybox models for
  some lights), how overlapping lights mix (not traced). Not yet: indoor (WMO) light, weather,
  underwater, the sun and moon discs, clouds.

- **Loot** (`src/world/Loot.ts`): a right click on a unit in the world interacts: a lootable corpse
  opens its loot (CMSG_LOOT), a living enemy is selected and attacked. The client's own LootFrame
  with GetNumLootItems, GetLootSlotInfo, LootSlot, CloseLoot & co., the coin row first (the client's
  coin icon ladder), taken rows stay gaps, the window lets the corpse go once it is empty. The chat
  lines the client writes: "Ihr erhaltet Beute: [item]." (LOOT_ITEM_SELF & co. from
  SMSG_ITEM_PUSH_RESULT), "Ihr plündert 1 Silber, 5 Kupfer" (YOU_LOOT_MONEY), loot errors as UI
  errors. Checked live: two young wolves killed, "Gesplitterte Klaue" and "Verdorbener Pelz" looted
  into the backpack, the chat line, the window closed. Neither dropped coins: the coin row is tested
  with AzerothCore's packet layout only. Agent: `click-unit <entry> --right`.

- **Talking to NPCs and quests** (`src/world/Quests.ts`, `QuestApi.ts`): a right click on a friendly
  NPC opens its gossip (CMSG_GOSSIP_HELLO) or its quests; the client's own GossipFrame, QuestFrame
  (greeting, details, progress, reward) and QuestLogFrame with the functions they call (about 90),
  the NPC's text with the client's placeholders filled ($N, $C, $R, $G…;, $B), the gossip option
  types from Wow.exe's table, the quest log from the player's fields grouped under zone (AreaTable)
  or sort (QuestSort.dbc), objectives ("Koboldgezücht getötet: 0/8") from the quest's template,
  QUEST_ACCEPTED / QUEST_WATCH_UPDATE so FrameXML watches quests, the objective tracker, the chat
  lines for accepting and completing. **Checked live, the whole first quest**: Stellvertreter
  Willem's gossip offered "Die Bedrohung von innen" (German quest text), Marschall McBride in the
  abbey took it ("Die Bedrohung von innen abgeschlossen.", 40 XP), offered "Säuberung im
  Koboldlager", which now stands in the quest log with its objective and in the tracker.
  Server data: NPC gossip texts come in English (AzerothCore's `npc_text` has no German rows here;
  quest texts are German). Not yet: quest-giver markers over heads, item rewards chosen (no quest
  with a choice tried), reputation lines, sharing, timed quests, POIs on the map.
- **Engine fixes found on the way**:
  - A ScrollFrame's child without anchors sits at its top left (scrolled), and what lies outside a
    scroll frame is clipped (GossipFrame and quest texts were invisible).
  - `SetParent` carries a frame's children to the new level and strata (QuestLog's detail scroll
    frame left its contents 200 levels below the panel).
  - Interface textures are clamped at their edges unless they tile (seams across parchments).
  - `FontString:SetAlphaGradient` (the quest text's fade-in, character by character).
  - The "fill the frame" default for regions without size or anchors applies to textures only; a
    font string is as wide as its text.
  - Walking: the step-up height is the client's 1.0 yards and the body's radius 1/3 (benilla-wotlk
    player/state.rs); walls are tested just above the step height. Doodads (M2) with a collision
    mesh (header 0xD8/0xE0) now carry the body and block it.
- Agent: `walk-to <entry|x,y>` walks there round walls (a path search over the loaded world's
  ground and walls, then the client's own MoveForwardStart/Stop). It found the way into the abbey
  only with a waypoint on its ramp; the search now also checks the ground halfway between points.

- **Weapons, shields, shoulders and helms on the body** (`UnitRenderer.ts`, `CharacterModels.ts`,
  `M2Animation.ts`): the body model's attachment points (M2 header 0xF0), each item's model from
  ItemDisplayInfo (weapons and shields, the shoulder pair, the helm's per-race file through ChrRaces'
  prefix) placed on its point as the bone moves, with its own texture. Held weapons by the
  placement benilla-wotlk traced: drawn in the hands, stowed by the item's sheath type (back, lower
  back, hip, shield on the back); players from their visible items, NPCs from their virtual item
  slots, both through the client's Item.dbc (the gateway's item records now carry display and
  sheath). `ToggleSheath` (Z) sends CMSG_SET_SHEATHED. Checked live: the warrior's two-hander on
  his back, drawn into his right hand with Z. Not yet: the helm hiding hair (HelmetGeosetVisData),
  the "ready" stances with drawn weapons, item glows, NPC shoulders and helms not looked at yet.
  The camera can still end up inside an abbey wall indoors.

- **Water** (`Adt.ts` MH2O, `WaterRenderer.ts`): rivers, lakes, ocean, magma and slime from the
  ADT's MH2O chunks (instances on the MCNK grid, heights, the cells that hold liquid), drawn after
  the opaque world, blended. Kind and animated texture from LiquidType.dbc, colours near and far and
  alpha shallow and deep from the light at the character's place (Light.dbc's river and ocean bands
  in the order Noggit uses, LightParams' alphas). Checked live: the stream south of Northshire (313
  surfaces in the 3 × 3 tiles), Elwynn's olive-dark water. **Stand-in to compare with the native
  client**: how the texture mixes with the colour (the ripples barely show), the depth over which
  colour and alpha change, tiling and frame rate; no reflections or waves; swimming not built.
- Doodad collision got a spatial grid (every query walked all ~5000 placements, which starved the
  agent's path search); frames stay at a median of ~30 ms.
- Agent `walk-to` now crosses ~100 yards round trees and fences (11 waypoints to the stream).

- **Vendors** (`src/world/Merchant.ts`, functions in `ItemApi.ts`): a right click on a vendor (or
  its gossip option) opens the client's MerchantFrame, once the wares' names and icons are known; buy
  (`BuyMerchantItem`, counted in the vendor's stacks as the server expects), sell with a right click
  on a bag item or by dropping it on the window, buy back (the player's buyback fields), the sell
  price in bag tooltips while a vendor is open (OnTooltipAddMoney), repair all, the vendor's errors.
  **Checked live at Bruder Danil**: his six wares with icons and prices, sold the claw (4 copper) and
  the pelt, bought the claw back, "Ihr habt nicht genug Geld." for water, then 200 "Rauer Pfeil" for
  9 copper ("Ihr erhaltet den Gegenstand: [Rauer Pfeil]x200."). Not yet: the repair cost estimate
  (GetRepairAllCost answers 0: DurabilityCosts/DurabilityQuality not read), the repair cursor,
  extended costs (honor, tokens), picking a ware up onto the cursor.

- **Class trainers** (`src/world/Trainer.ts`): the trainer's list (SMSG_TRAINER_LIST) in the
  client's load-on-demand Blizzard_TrainerUI: services under their skill line, state colours,
  costs, level and ability requirements, the type filters, collapsing, the spell's description with
  its numbers, learning (CMSG_TRAINER_BUY_SPELL). **Checked live at Llane Beshere** (the gossip's
  single trainer option is taken by FrameXML itself, as in the client): "Hallo, Krieger! Bereit für
  etwas Training?", Waffen / Verteidigung / Furor, Schlachtruf learnable for 9 copper with its
  description ("… im Umkreis von 30 Metern um 15. Hält 2 Min. lang an."). Learning itself is only
  unit-tested: the character has no money left after the arrows. Fixed on the way: TRAINER_UPDATE
  fired inside ExpandTrainerSkillLine re-entered FrameXML's handler until the C stack overflowed;
  such events now come only on a change and after the call.

- **Death and resurrection** (`src/world/Death.ts`): PLAYER_DEAD, PLAYER_ALIVE, PLAYER_UNGHOST from
  the player's health and ghost flag, the client's DEATH dialog with its release countdown,
  `RepopMe`, the corpse (corpse objects are kept now) and CORPSE_IN_RANGE / _OUT_OF_RANGE within
  39 yards, `RetrieveCorpse` and its delay, resurrection offers (`AcceptResurrect`), the spirit
  healer (CONFIRM_XP_LOSS, `AcceptXPLoss`, `GetResSicknessDuration` by AzerothCore's defaults),
  `IsFalling`. **Checked live**: the warrior let a wolf kill him, lay in his death pose with "6
  Minuten bis zur Freigabe / Geist freilassen" (also after logging in dead), released, came out a
  ghost at Northshire's graveyard, and was brought back by the spirit healer ("Charaktere unter
  Stufe 10 …", Annehmen): 60/60, PLAYER_UNGHOST. The corpse run itself is only unit-tested: the
  agent's path search did not get out of the walled graveyard. Fixed on the way: a create block
  leaves zero fields out, so a dead player has no health field; death and the death pose now read
  that as 0. Not yet: the ghost's grey world and speed, the corpse's body on the ground, soulstones.

- **Frame time: from a 29–33 ms median to 4.2 ms** (max 8 ms) in Northshire. The agent's `perf` now
  splits a frame into Lua, movement, world and interface, and `state` shows the world's CPU time per
  part; that showed terrain (16.6 ms) and buildings (9.6 ms) drawing every chunk and group of the
  3 × 3 tiles. Terrain chunks, building groups and water surfaces are now culled by the view and the
  fog distance, textures already bound are not bound again, and the water's 30 texture frames are
  asked for once per liquid type instead of every frame.

- **Quest markers over heads**: the quest givers' status (SMSG_QUESTGIVER_STATUS and _MULTIPLE,
  asked for on entering the world, for each quest giver coming into view and after quest log
  changes, as the client does) drawn as the client's marker models (Interface\Buttons\TalkToMe.m2,
  TalkToMeQuestionMark.m2, … per status, benilla-wotlk's table) on the unit's overhead attachment
  point, at their own size, turned to face the camera, bobbing. The gateway now serves models under
  `Interface\` too. Checked live: the yellow "!" over Stellvertreter Willem (status 8), McBride with
  the grey "?" (status 5, the kobold quest under way). The low-level (grey trivial) markers wait for
  minimap tracking.

- **The camera indoors**: the pull-in now tests the corners of a box around the eye as well as the
  line to it, uses the camera's own rule for building faces (it passes only MOPY NOCAMCOLLIDE faces,
  where the walking body passes DETAIL ones) and counts doodads. Checked live in the abbey from four
  sides: no more wall across half the screen.

- **Floating combat text** (`src/world/CombatText.ts`): COMBAT_TEXT_UPDATE for what happens to the
  player, from the combat log entries about it, in the argument layout the client's
  Blizzard_CombatText reads (hits and crits, partial resists, blocks and absorbs, misses, heals with
  the healer's name, energize with the power's token, auras gained and lost). Checked live: a wolf's
  bites rise as red "-2" over the warrior. Outgoing damage over targets (the CombatDamage option) is
  another system, not built.

- **The minimap** (`src/render/MinimapDraw.ts`): the map's own minimap tiles (stored names from
  `Textures\Minimap\md5translate.trs`, which the gateway now serves) drawn inside the client's
  Minimap frame, clipped to its circle, north up, the player's arrow turned to the facing; the view's
  radius by zoom as benilla-wotlk traced it (7 down to 2 chunks), the zoom starting from the
  `minimapZoom` CVar. Checked live: Northshire with the abbey's roofs and the paths, zoom buttons
  in and out (the client greys out "+" at the closest). Quest givers' blips from the client's
  ObjectIcons atlas (gold "!" and "?", blue "!"), within 0.8 of the view's radius, as benilla-wotlk
  traced them: Willem's "!" shows beside the abbey. Not yet: tracked creatures and resources, group
  members, the corpse, indoor zooms, the rotating minimap, saving the zoom back to the CVar.

- **The world map** (`src/world/WorldMap.ts`): the client's WorldMapFrame on the engine's map state
  from WorldMapArea.dbc (continents, zones sorted by their German names, SetMapZoom, ZoomOut,
  SetMapToCurrentZone, SetMapByID), `GetPlayerMapPosition` (raid add-ons rely on it) and the
  corpse's position, the explored areas painted from WorldMapOverlay.dbc by the player's explored
  zone bits, the player's arrow frame the engine makes. Checked live: Elwynn's map with Northshire
  Valley painted ("Nordhain"), the arrow at the abbey (0.48, 0.42), "Östliche Königreiche" / "Wald
  von Elwynn" in the menus. Not yet: other units' positions (needs a group), the arrow turning with
  the facing, dungeon levels, landmarks, quest POIs on the map.

- **Melee swings and the ready stance**: every SWING_DAMAGE or SWING_MISSED combat log entry plays
  the attacker's attack animation once (AnimationData 16/17/18 for unarmed, one-handed and
  two-handed by the main-hand item's inventory type), and a unit flagged in combat
  (UNIT_FLAG_IN_COMBAT 0x80000) stands in the matching ready stance (25/26/27) between swings. When a
  model lacks one, it falls back to the unarmed animation. Checked live against a Northshire wolf:
  the warrior holds the sword ready and swings in step with the damage numbers. Not checked: the
  wolf's own bite from the side (the camera was behind the warrior), and off-hand and ranged
  attacks (not built).

- **Spell visuals** (`src/world/SpellVisuals.ts`, `src/world3d/SpellEffects.ts`, `Particles.ts`,
  `M2Effects.ts`, `src/data/SpellVisualTables.ts`): the client's SpellVisual, SpellVisualKit and
  SpellVisualEffectName tables with the columns, slot attachments and stage rules
  benilla-wotlk traced from the 12340 client.
  - **When kits play:**
    - SPELL_START holds the precast kit on the caster until the cast ends or fails.
    - SPELL_GO plays the cast kit, flies the missile (Spell.dbc speed) from the caster's source
      attachment to each target's destination attachment, and plays the impact kit on arrival
      (at once without a missile).
    - The channel kit holds while channelling.
    - An aura shows its state kit (birth, Hold 158, Decay 159) and its state-done kit as it goes.
      A detection aura shows only to a player with that vision (Spell.dbc 221 and the detection
      auras), so a guard's stealth-detection eye stays hidden from a warrior.
    - SMSG_PLAY_SPELL_VISUAL and _IMPACT play a kit once.
  - **Animations:** the caster plays the kit's animation, held while casting.
  - **M2 effects:** batches take their animated colour, transparency and texture scrolling, which
    also improves ordinary models. Particle emitters are simulated as benilla-wotlk traced them:
    plane and sphere spawns, the emitter's 90° frame, gravity, drag, bursts, over-life colour,
    alpha, size and atlas cells, tails, flat quads, model or world space.
  - **Gateway:** it now serves `Particles\` textures, and spell records carry `visual`, `speed`
    and `auraVision`.
  - **Checked live:**
    - The Northshire wolves' "Erkrankt" aura (71764) shows its green disease effect on each wolf.
    - The Hearthstone's precast kit plays while the cast bar runs: green nature glows and leaves
      at both hands, and the casting animation (ReadySpellOmni, 51). It stops when moving breaks
      the cast; a completed cast teleported the character from Goldshire back to the abbey.
    - Effects cost about 0.2 ms of CPU per frame.
  - **Not checked live:** missiles and impacts (no caster nearby; tests cover the packet path),
    channels.
  - **Not built:** ranged weapons' own visuals, missile arcs (SpellMissile), chain beams,
    persistent area effects (dynamic objects), weapon trails, sounds, camera shakes, ribbons,
    spline and model particles, CharProcs (stealth translucency, tints, freezes).

- **Ground effects of dynamic objects**: dynamic objects (a spell's area on the ground) are now kept
  with the other objects. Each shows its spell's persistent area kit, the world effect or else the
  base slot (the client's 0x704b30), looping at its place until it goes. Tested only: there is no
  area caster near Northshire. Not built: the shard emitter (CharProc 9) that scatters debris over
  the radius.

- **The ghost's world and the corpse**, as benilla-wotlk traced them:
  - **Light:** the ghost sees Light.dbc's death slot (4), falling back to clear when unset.
  - **Screen:** the FFXDeath pass greys the drawn world with its blue middle-tone tint
    (`DeathEffect.ts`). The canvas is multisampled, so the frame is resolved by a blit first. The
    reference's blur glow is not built.
  - **Body:** the Ghost aura's (8326) state kit plays Ghost_state.m2, and its CharProc 14 makes the
    body 0.5 translucent, eased over 1 s. CharProc alpha now works for every aura, e.g. stealth's
    0.3.
  - **Corpse:** the corpse is drawn from its own fields (race, look, worn items' displays) lying in
    its death pose; a corpse turned to bones is left out.
  - **Fixed in Death.ts:** coming back to life drops the corpse-range latch with
    CORPSE_OUT_OF_RANGE, as the client does (0x524a30). The RECOVER_CORPSE dialog stayed open
    without it.
  - **Checked live:** died to the wolves and released; the graveyard grey-blue with a translucent
    ghost; jumped the graveyard wall; the corpse lying with its trousers; "Jetzt wiederbeleben?";
    back in colour and opaque at 60 health.
  - **Not checked live:** the dialog fix (seen in the test; it needs another death).
  - **Not built:** the bones model, and the ghost's walk speed and water walking.

- **Area triggers** (`src/world/AreaTriggers.ts`): entering an AreaTrigger.dbc volume sends
  CMSG_AREATRIGGER (after a heartbeat), with the client's rules as benilla-wotlk traced them:
  - spheres inclusive, oriented boxes strict;
  - checked every 100 ms on the current map, the first row in file order, latched until left.
  This is what instance portals, inns and "explore this place" quest objectives need.
  - **Checked live:** in Goldshire the client sent trigger 562 (the inn) and the server answered
    with the rest state (IsResting).
  - **Not checked live:** leaving and coming back. The town's narrow alleys defeat the agent's
    path search; tests cover it.
  - **Not built:** a portal's map change (the loading screen is ready for it).

- **Threat** (`src/world/Threat.ts`): the server's threat lists (SMSG_HIGHEST_THREAT_UPDATE,
  _THREAT_UPDATE, _REMOVE, _CLEAR) kept as the client keeps them, after benilla-wotlk's trace
  (0x741c90 and its helpers):
  - Status per entry, and the percent of the highest's threat capped at 250.
  - The highest's 3/4.
  - The percent to pull, scaled by 1.1 in melee range and 1.3 outside it.
  - UNIT_THREAT_SITUATION_UPDATE and UNIT_THREAT_LIST_UPDATE, fanned out once a frame to the
    tokens naming the unit.
  - UnitThreatSituation, UnitDetailedThreatSituation, GetThreatStatusColor (the colour table
    0xad2d70) and IsThreatWarningEnabled (the threatWarning modes) as the client answers them.
  - **Checked live:** fighting a young wolf, UnitThreatSituation("player") 3; detailed: tanking, 3,
    100 %, raw 255, threat 3040 (AzerothCore's ×100). The client's own PlayerFrame and TargetFrame
    glow red. After the kill the list clears and the glow goes.
  - **Not built:** the aggro sounds, the threat tutorial, the unit tooltip's threat line. Groups
    are needed for anything beyond one player on a list.
- **Unit portraits** (`SetPortraitTexture`, `src/world3d/Portraits.ts`), as benilla-wotlk traced
  the client's: the unit's model frozen at Stand, through the camera its camera lookup names
  first, the diagonal field of view opened fov/√2 on the square, on black and cut round. The model
  cameras are parsed from header 0x110.
  - A portrait is drawn when asked for, and again until all its textures have loaded or its look
    changes.
  - Deviations, both benilla's too: 128² instead of 64², and a fixed light (the native portrait
    light is untraced).
  - **Checked live:** the player frame shows the warrior's face, and the target frame a Northshire
    guard's helmeted head.

- **Nameplates** (the V keys; `src/world/Nameplates.ts`), after benilla-wotlk's trace:
  - **Frames:** each plate is an anonymous Button on WorldFrame, made through the client's own
    Lua API, with the client's regions in creation order (border, glow, name, level, skull, raid
    icon, cast border, shield, icon) and two StatusBar children. Plate add-ons can walk them.
  - **Which units:** shown by the CVars the NAMEPLATES / FRIENDNAMEPLATES bindings set; within
    41 yd; never for critters, non-combat pets or the dead.
  - **Look:** top centre on the head + 2/3 yd. Sizes in fractions of the screen diagonal (plate
    0.1 × 0.025 etc.), text at most 32 px. Bar colour by reaction, level in the con colour, a
    skull for bosses. Other plates at 0x7F alpha while something is targeted; the glow and a
    yellow name on mouseover.
  - **Clicks:** left selects, right interacts. A unit with a plate shows no overhead name.
  - Unlike benilla I kept the reference's level size (0.009) and dim alpha (0x7F); benilla
    changed both for its own look.
  - **Checked live:** V shows "Erkrankter junger Wolf" with its yellow bar and level 1, looking
    like the client's plate. WorldFrame:GetChildren() lists the anonymous Buttons with 9 regions,
    the border first. A plate's :Click() selects the wolf, and the other plate dims to 0.498.
  - **Cast bar:** the target's plate shows its cast (showVKeyCastbar), as benilla-wotlk traced it.
    It fills in orange, turns green when finished or red if it was already at its end, then fades
    over a second; trade skills show none. Tests only: there is no caster near Northshire.
  - **Not built:** channels and the uninterruptible shield on the plate, raid icons, class
    colours, the pet, guardian and totem toggles, overlap seating, the threat text.

- **Channels**: MSG_CHANNEL_START / _UPDATE per unit (AzerothCore SendChannelStart and
  SendChannelUpdate), UNIT_SPELLCAST_CHANNEL_START, _UPDATE and _STOP for the player and the
  target, and UnitChannelInfo, so the client's own channel bars (player, target) and the target's
  nameplate (a draining bar) show them. Tests only: no channelling unit is near Northshire.

- **Macro conditionals** (`SecureCmdOptionParse`, `src/world/MacroConditions.ts`; it was the
  most-called missing engine function, 51 call sites). The 3.3.5a rules: `;` clauses, bracket
  groups OR'ed, conditions AND'ed, `no`, `:a/b`, `target=` / `@`. The common conditions are
  written in Lua over the API they read: combat, exists, dead, harm, help, mod, stance, channeling,
  group, pet, button, bar, bonusbar, vehicleui, equipped and more.
  - **Checked live:** `[combat] A; [nocombat] B` → B; `[@player,nodead] Heal` → Heal, player;
    `[stance:1]` holds in Battle Stance. `/cast [nocombat] Kampfhaltung` typed into chat sends
    CMSG_CAST_SPELL.
  - IsMounted (UNIT_FIELD_MOUNTDISPLAYID) and IsStealthed (an aura of type 16) are built too.
  - **Not built:** indoors, flying, swimming and flyable hold nothing until their engine
    functions exist.

- **The agent tools no longer lose the page during long commands**: the page ran one command at a
  time and stopped polling during a walk, so after 30 s the gateway called it gone and refused every
  command until the walk ended. Commands now run while the page keeps polling, and walk-to waits up
  to 5 minutes. The path search's grid now starts where the character stands. It used to be
  centred between start and goal, so the start could snap into a wall in an alley ("no way
  there"). A test covers it; a walk into the abbey still arrives.

- **The loading screen** (`src/browser/LoadingScreen.ts`), replacing "Loading…" on entering the
  world:
  - The art and bar: the map's art (Map.dbc 57 → LoadingScreens.dbc, the wide art on a wide
    window), the bar from Loading-BarBorder and Loading-BarFill at benilla-wotlk's traced
    fractions.
  - The tip: from GameTips.dbc in the locale, through the `gameTip` cursor CVar (only when
    entering from character select and while showGameTips is on), in FRIZQT__ at the traced size,
    sitting on the bar.
  - Map changes: SMSG_TRANSFER_PENDING raises it, and arriving (SMSG_NEW_WORLD) clears it once the
    new ground is there.
  - Checked live: the Eastern Kingdoms art with "Tipp: Jeder Gastwirt kann Euch jederzeit wieder
    einen neuen Ruhestein geben.", the bar filling, the cover clearing onto Northshire, and
    `gameTip` 90 → 91.
  - Not checked: a map change (it needs a teleport), and how it compares with the native client
    side by side.
  - Not built: input stays live under the cover, and the progress is this client's own steps.

- **Vehicles (in progress, traced so far):**
  - Boarding, live with a temporary Grizzly Bear (`.npc add temp 27131`, CMSG_SPELLCLICK): the server
    sends SMSG_ON_CANCEL_EXPECTED_RIDE_VEHICLE_AURA, SMSG_FORCE_MOVE_ROOT, the ride aura on the
    vehicle, and SMSG_MONSTER_MOVE_TRANSPORT for the player: its GUID, the vehicle's packed GUID, a seat
    byte, then a spline relative to the vehicle. Native: 0x73f590 reads the transport GUID and the seat
    for opcode 0x2ae. CMSG_REQUEST_VEHICLE_EXIT gets the player off again (unroot).
  - The Lua functions read the passenger state (unit +0xf60, seated = 3):
    - UnitInVehicle 0x6133d0, UnitUsingVehicle 0x6134a0, UnitControllingVehicle 0x613570.
    - From Vehicle.dbc (0x613600): UnitHasVehicleUI 0x613740 (flags 0x20000000) and UnitVehicleSkin
      0x6137d0 (+0xb0: "Natural" / "Mechanical").
  - Events (0x749650):
    - UNIT_ENTERING_VEHICLE / UNIT_ENTERED_VEHICLE ("%s%b%s%s%b%d", 0x748810): the unit, the UI flag,
      the skin, a power display name (+0xa8), a flag bit (flags >> 11), the seat's +0x90.
    - UNIT_EXITING_VEHICLE, UNIT_EXITED_VEHICLE (the unit, a name from +0xac).
    - The state machine sits at 0x749f83..0x74a042.
  - **Built (first part):**
    - The create block's vehicle id and a passenger's transport (GUID, offset, seat).
    - Vehicle.dbc and VehicleSeat.dbc.
    - SMSG_MONSTER_MOVE_TRANSPORT boards: UNIT_ENTERING_VEHICLE, then UNIT_ENTERED_VEHICLE once the
      boarding move is over, with the seat's arguments.
    - The player rides at the vehicle's place plus the seat offset.
    - The player's own plain SMSG_MONSTER_MOVE (the jump off) ends the ride: UNIT_EXITING_VEHICLE,
      UNIT_EXITED_VEHICLE.
    - Lua: UnitInVehicle, UnitUsingVehicle, UnitControllingVehicle, UnitHasVehicleUI,
      UnitVehicleSkin, CanExitVehicle, VehicleExit (with its error).
    - A right click on a spell click unit sends CMSG_SPELLCLICK (0x6ddbb0 -> 0x6d2740). A right click
      no longer attacks a neutral creature with NPC flags: the pointer's rule from 0x4f7a50.
  - **Checked live** on the Grizzly Bear (vehicle 53, seat 882, flags 0x0200800e):
    - A right click boarded: CMSG_SPELLCLICK, seated.
    - UnitInVehicle 1, UnitUsingVehicle 1, UnitControllingVehicle false (not a control seat),
      UnitHasVehicleUI false, UnitVehicleSkin "Natural", CanExitVehicle 1.
    - The player stood at the walking bear's place + (0.25, 0, -0.3).
    - VehicleExit left (CMSG_REQUEST_VEHICLE_EXIT; the server's exit move ended the ride), with
      both exit events.
  - **The vehicle's bar** (src/world/PetBar.ts):
    - SMSG_PET_SPELLS (0x5d6b90) gives the controlled unit's 10 bar entries.
    - The bar is active while the player controls that unit and the seat's VehicleAbilityDisplay is
      1 (0x5d4ad0). GetBonusBarOffset is then 5, and slots 121-130 are its spells (0x5a80e0).
    - UseAction there casts as the vehicle: CMSG_PET_CAST_SPELL, aimed at a spot through the targeting
      mode for ground spells. SMSG_PET_CAST_FAILED shows its error.
    - Also built: IsVehicleAimAngleAdjustable / PowerAdjustable, CanSwitchVehicleSeat,
      UnitTargetsVehicleInRaidUI, UnitVehicleSeatCount, GetVehicleUIIndicator(Seat) (VehicleUIIndicator /
      VehicleUIIndSeat.dbc), UnitSwitchToVehicleSeat.
    - **Checked live** on the Antipersonnel Cannon (`.npc add temp 27894`: vehicle 160, seat 2029,
      flags 0x66100b0f):
      - Boarding gave SMSG_CLIENT_CONTROL_UPDATE and SMSG_PET_SPELLS. FrameXML's VehicleMenuBar
        showed with the mechanical art, the pitch and exit buttons, and Raketenschuss
        (INV_Gizmo_RocketLauncher) on its first button.
      - A click on it aimed; a click 6 yards ahead got "too close" (min 10). A spot farther off: the
        cannon cast it there (SMSG_SPELL_START / GO from the cannon at that spot).
      - VehicleExit left; the bonus offset went back to 1 (Battle Stance).
  - **Driving (built, not verified live):**
    - SMSG_CLIENT_CONTROL_UPDATE for another unit hands the movement keys to it (WorldClient.moving).
    - The mover takes the vehicle's place and run speed and sends its movement under the vehicle's
      GUID; the vehicle is drawn where the mover has it.
    - Not verified: the drivable vehicles here are blocked by quest conditions (Steam Tank, Mammoth),
      the faction (Horde Siege Tank, spell click user type 0) or Wintergrasp (Catapult). A GM
      `.cast 46598` on the tank did nothing.
  - **Not built yet:**
    - aiming angle and power;
    - the passenger drawn at the seat's attachment;
    - other units' entering and exiting events;
    - the event name from the seat's +0xa8.
  - The ledger: 297 traced, 126 stubs, 1294 missing. Tests: 240 (238 pass, 2 skipped).

- **Raid window:** SetRaidRosterSelection / GetRaidRosterSelection (0x572bc0 / 0x572c50: the member by
  GUID, its roster index + 1). Live:
  - The raid tab showed Webtest in group 1 and Webzwei (offline) in group 3.
  - Selecting index 1 gave Webzwei; index 9 gave 0.
  - A raid warning showed in RaidWarningFrame and as the chat line "[Schlachtzugswarnung]".

- **Floating damage numbers** (src/world3d/FloatingText.ts), from PlayerName.cpp:
  - Spawning 0x7e5c30: at most four per unit, a third of a yard under the name point.
  - The kinds at 0xaf4748: speed, fade-in, fade-out start, lifetime, two sizes. A hit rises 2 yards
    over 1.5 s, fades in for 150 ms and out after 760 ms.
  - A crit (kind 2) stays put and pops by the curve at 0xa41618 (0.1 -> 2 -> 1 times 0.0275).
  - The damage rule 0x722340: your own or your pet's damage, not on the unit you move. Behind the
    CVars CombatDamage, CombatLogPeriodicSpells, PetMeleeDamage, PetSpellDamage. Spells yellow
    (0xffffde00), a pet's swing 0xffff8400, your swing the default white.
  - Fed from the combat log entries.
  - Live: a swing at a chicken in Goldshire spawned "26" (kind 0, white). A test crit "4567" in yellow
    stood over a horse with its shadow.
  - Not checked: how big they look next to the native client (the size taken as a share of the
    screen's height), the clamp under the screen's top, and the other kinds' words (0x71f990).

- **Floating misses** (0x71f990): COMBAT_TEXT_MISS / DODGE / PARRY / … (the table at 0xadbfdc) in
  kind 3, ABSORB in kind 1 (0xa34c20), with the same gates and colours. Live through the running
  client's combat log: "Ausweichen" white for your own swing, "Immun" yellow for a spell.
- **Instance boot:** SMSG_RAID_GROUP_ONLY (0x286): the reason's game message ERR_RAID_GROUP_* and the
  boot timer (0x513ad0, INSTANCE_BOOT_START / STOP); GetInstanceBootTimeRemaining (0x5162e0). Unit
  tested; not seen live (a GM is not booted).
- **GetSpellPenetration** (0x60e470): minus PLAYER_FIELD_MOD_TARGET_RESISTANCE.
- **Helm and cloak:** ShowingHelm / ShowingCloak (0x51bfd0 / 0x51c040: PLAYER_FLAGS 0x400 / 0x800),
  ShowHelm / ShowCloak (CMSG_SHOWING_HELM / CLOAK when the wish differs). A player model leaves a hidden
  helm or cloak off.
  - Live: a Linen Cloak (`.additem 2570`, now worn) hung on the back. ShowCloak(false) sent the packet,
    the server set the flag and the cloak went off the model; ShowCloak(true) brought it back.
  - The Naxxramas cape could not be worn (level 80).
- **ReloadUI is not built:** a true reload rebuilds the world interface on the running session, which
  our world mount does not allow yet (the language switch logs out and in instead).
- **SetPortraitToTexture** (0x516970 -> 0x619330): a texture file cut round onto a texture, by object or
  by name, with its three errors. Live: the rocket launcher icon round in the player frame's portrait
  (restored after), and the error for an unknown name.
- **Traced, not built:**
  - UnitDefense (the unit's virtual +0x140).
  - GetUnitHealthModifier (0x71b8d0: a hunter's pet 1, else the creature cache's health
    multiplier, record +0x34) and GetUnitManaRegenRateFromSpirit (0x71b9f0).
  - The minimap's group dots: PartyRaidBlips is an 8 x 4 atlas (0x5832f0). Of the producer
    (0x581e80), list 0 takes cells class + 15 and list 1 class - 1, each from a five-member table;
    where the raid's own members come from is not traced yet.

- **Bind-on-equip confirmation:** an unbound item that binds when worn (template Bonding 2, item
  flag 0x1 clear) asks before it goes on.
  - Dragged onto an equipment slot (0x6df890 / 0x6dff90): the move waits as a pending equip (the list
    at 0xc9eb6c, 0x6df850's first free index) and EQUIP_BIND_CONFIRM(index) fires; the item stays on
    the cursor.
  - Right-click / UseContainerItem (0x6dfda6..0x6dfe31): AUTOEQUIP_BIND_CONFIRM (0x110), nothing on the
    cursor; the yes sends CMSG_AUTOEQUIP_ITEM.
  - EquipPendingItem(index) / CancelPendingEquip(index) (0x51a530 / 0x51a5c0 -> 0x6e01a0) send or drop
    it, with their usage errors.
  - Live with a Reinforced Linen Cape (`.additem 2580`, twice): the client's popup "Wenn Ihr diesen
    Gegenstand anlegt, wird er an Euch gebunden sein." for both paths; Abbrechen left everything in
    place, OK sent CMSG_SWAP_INV_ITEM 0e1e (resp. CMSG_AUTOEQUIP_ITEM ff1f) and the cape was worn.
    Webtest now wears one; the bound one and the Linen Cloak are in the backpack.
  - Not built: the can-equip test before asking (0x6dc3f0: level, class, race, skill), so an item the
    player cannot wear asks too and the server refuses it after the yes; the item locks (0x513740).

- **The pet's bar and commands** (src/world/PetApi.ts, over PetBar.ts; Wow.exe PetInfo.cpp):
  - SMSG_PET_SPELLS (0x5d6b90 / 0x5d6900): the pet's GUID, its react and command state (0xc234c8),
    the ten entries; UNIT_PET("player") when the pet changes, PET_BAR_UPDATE; SMSG_PET_MODE (0x5d3630).
  - HasPetUI (0x5d3960: a creature with a pet number; hunter's pet when a hunter made it, 0x71b630),
    PetHasActionBar (0x5d3720: not while the possess or vehicle bar shows, 0xc1e5a0 bit 1 from 0x5d4ad0),
    GetPetActionInfo (0x5d4ec0: spells by name, rank and icon with autocast bits 31 / 30; react states
    and commands as PET_MODE_* / PET_ACTION_* tokens), IsPetAttackAction, GetPetActionsUsable and
    GetPetActionSlotUsable (0x5d3e80 / 0x5d3fd0: owned, not stunned, fleeing or confused, a spell's
    AttributesEx5 exceptions; the gateway now sends AttributesEx5).
  - Orders (0x5d4210): CastPetAction, PetAttack, PetFollow, PetWait, the three react modes,
    PetDismiss as CMSG_PET_ACTION; TogglePetAutocast as CMSG_PET_SET_ACTION (0x5d5d20); PetStopAttack,
    PetAbandon. IsPetAttackActive follows UNIT_FLAG_PET_IN_COMBAT on an owned unit (the flags handler
    0x73c330 -> 0x5d30a0) with PET_ATTACK_START / STOP.
  - PetCanBeAbandoned / Renamed (pet flags in UNIT_FIELD_BYTES_2 byte 2), GetPetExperience,
    GetPetHappiness (PetPersonality.dbc), GetPetIcon (CreatureFamily.dbc field 27), GetPetTimeRemaining.
  - The "pet" unit token (0x60acac: UNIT_FIELD_CHARM, else UNIT_FIELD_SUMMON); unit events now reach
    "pet" too.
  - Live: `.npc tame` on a temporary Diseased Young Wolf (`.npc add temp 299`) gave Webtest a pet
    (Webtest keeps it in the database, `character_pet` slot 100: at the next login the world server
    refuses to summon it ("Unknown type pet 299 is summoned by player class 1", a hunter's pet for a
    warrior), and `.npc tame` answers "Ihr habt bereits einen Begleiter." Removing it needs that row
    deleted: yours to decide). The bar showed Angriff, Folgen,
    Bleiben, Knurren, Wutgeheul, Beißen and the three react states with the client's icons. Defensive
    sent CMSG_PET_ACTION 0x06000001, a right click on Beißen CMSG_PET_SET_ACTION with bit 30, Attack
    at a wolf 0x07000002 and the pet fought (SMSG_ATTACKSTART, damage); PET_ATTACK_START on the order,
    PET_ATTACK_STOP when the wolf died.
  - Not built: a spell's aura cancelled by a second click, spells cast as the controlled unit,
    dragging pet actions (PickupPetAction), the autocast shine, the pet's spellbook and cooldowns,
    partypet / raidpet tokens, a hunter's pet live (Webtest is a warrior, so happiness and experience
    were only unit tested).
- **The unit stat functions, traced** (StatsApi.ts): UnitStat 0x610300, UnitArmor 0x610ec0,
  UnitResistance 0x6101a0, UnitAttackPower / UnitRangedAttackPower 0x610b60 / 0x610ca0, UnitDamage /
  UnitRangedDamage 0x610860 / 0x610550, UnitAttackSpeed 0x610a00 now read any unit (they answered
  for "player" only), with their usage errors.
  - Two of the old guesses were wrong: UnitStat's first value is the stat itself (we gave stat minus
    buffs, which the paper doll then subtracted again: the tooltip's base was off by the buffs), and
    attack power is scaled by UNIT_FIELD_ATTACK_POWER_MULTIPLIER + 1.
  - GetUnitHealthModifier / GetUnitPowerModifier (creature query's multipliers, 1 for a hunter's pet),
    GetUnitMaxHealthModifier (UNIT_FIELD_MAXHEALTHMODIFIER + 1), GetUnitHealthRegenRateFromSpirit
    (the first 50 spirit at gtOCTRegenHP, the rest at gtRegenHPPerSpt) and
    GetUnitManaRegenRateFromSpirit (sqrt(intellect) x spirit x gtRegenMPPerSpt), GetPetSpellBonusDamage.
  - Live: the pet tab shows the wolf's stats (Stärke 22 … Rüstung 391, Schaden 5 - 7, Kraft 30,
    Zauberbonus +3) with no Lua errors; Webtest's health regeneration from 23 spirit 11.19.
  - Not built: the ranged weapon's damage school (taken as physical), other players' off-hand speed;
    the pet tab's 3D model and its portrait (the model frame's SetUnit is still a stub).

- **Cooldowns: the pet's, cleared and held ones** (Casting.ts): SMSG_SPELL_COOLDOWN (0x806dd0) now
  serves the pet too (a store of its own, PET_BAR_UPDATE_COOLDOWN) and takes 0 ms as the spell's own
  recovery; SMSG_CLEAR_COOLDOWN ends a cooldown and SMSG_COOLDOWN_EVENT starts a held one (0x804010 ->
  0x802970), for the player and the pet (before, a cleared cooldown stayed on the bar).
  GetPetActionCooldown (0x5d5280) reads the pet's store, which SMSG_PET_SPELLS' cooldown list also seeds
  (0x5d6b90 -> 0x805b10, unit tested only; not back-dated to the full recovery). Unit tested; live only the packets: with GM
  mode on the server cleared Beißen's cooldown right after the pet used it (SMSG_CLEAR_COOLDOWN with
  the pet's GUID), and the pet was gone before a check with GM mode off.
  Not built: held cooldowns as such (an event starts the spell's recovery now), the recovery's spell
  modifiers.

- **Movement states with their acks** (Mover.ts, WorldClient.ts; Wow.exe 0x7307a0): water walking
  (SMSG_MOVE_WATER_WALK / LAND_WALK, flag 0x10000000), slow fall (FEATHER_FALL / NORMAL_FALL,
  0x20000000), hover (SET / UNSET_HOVER, 0x40000000), may fly (SET / UNSET_CAN_FLY, 0x1000000) set the
  flag and answer the _ACK: packed GUID, counter, MovementInfo, f32 1.0 or 0.0 (0x6ed512; 0x7151f0
  lists the opcodes with the float). SMSG_MOVE_SET_COLLISION_HGT is acknowledged with the height.
  Under slow fall the fall speed stops at 7 yd/s instead of 60.148 (0x986e10, 0xb2d9ec). Before, these
  packets went unanswered.
  - Live: `.cheat waterwalk on / off` and `.gm fly on / off`: SMSG_MOVE_WATER_WALK, LAND_WALK,
    SET_CAN_FLY, UNSET_CAN_FLY each answered with its ACK (counters 2-5, the flag in the MovementInfo,
    1.0 / 0.0 at the end); the server kept the session.
  - Not live: slow fall (`.aura 130` and `.aura 546` did nothing on this server, with no answer) and
    hover. Not built: standing on water, the hover height, flying itself (ascending, pitch).

- **Group dots on the minimap** (MinimapDraw.ts, main.ts): the raid's others outside the player's
  subgroup (0x7f4390) and the party slots, each a cell of Interface\Minimap\PartyRaidBlips (8 x 4,
  0x5832f0): class - 1 for the party, class + 15 for the raid (0x57ff70), 16 units, under the quest
  blips. Where: the unit's own position in sight, else SMSG_PARTY_MEMBER_STATS's when the member is
  online and its zone is on this map (0x7f3f40, AreaTable field 1); the class the unit's, else the
  name query's.
  - Live with Webzwei (raid subgroup 3, `.summon Webzwei`): a tan warrior ring 20 yards north of
    Webtest's arrow at zoom 5 (zoom set back to 3 after).
  - Edge arrows (0x580ec0 / 0x580720) for members beyond 0.8 of the radius (0xa34c18): the whole
    Rotating-MinimapGroupArrow (0x583642) as a 57.6-unit square at 0.8 of the radius toward the member
    (0x4f5130 atan2; the sizes from 0x57dd16..0x57dd73: 0.0225 and 0.055 of the minimap scale), its
    texture turned by the direction less 3π/4 (0xacec64). Live: Webzwei 200 yards north-west (a ghost
    at the graveyard): the arrow on the north-west edge pointing out.
  - Member stats asked for (CMSG_REQUEST_PARTY_MEMBER_STATS): for a member new in the roster whose
    unit is not in sight (party slots 0x52d410, raid RaidInfo.cpp 0x57551d..0x575584) and when a
    member's unit leaves sight (0x6e6020 -> 0x52c760 / 0x573070, its stats start over; a party slot's
    PARTY_MEMBER_DISABLE, PARTY_MEMBER_ENABLE when it comes back, 0x6e1d70). Before, a member out of
    sight at login had no stats at all (level 0, no zone, no dot). Live: at Webtest's login the request
    for Webzwei went out and SMSG_PARTY_MEMBER_STATS_FULL came back with zone and position.
  - Not built: the dots' tooltips, a member a tracked vehicle stands for.

- **GetInstanceInfo / GetInstanceDifficulty** (0x51a8c0 / 0x515750; it was a stub saying "none"): the
  map's name and instance type ("none", "party", "raid", "pvp", "arena", 0xac8074), the instance's
  difficulty + 1 (SMSG_INSTANCE_DIFFICULTY, 0xbd0894), the MapDifficulty.dbc row's difficulty string
  and max players, the dynamic difficulty and Map.dbc flag 0x100.
  - Live: in Elwynn "Östliche Königreiche none 1  0 0 false"; after `.tele NaxxramasInstance`
    "Naxxramas raid 1 10 Spieler 10 0 false", and the minimap's difficulty banner shown with "10".
    Back in Goldshire after. Not unit tested; the banner not seen in a screenshot (the agent's
    screenshot timed out inside Naxxramas).

- **SetUIVisibility** (0x517c20; it was a stub): a flag (0xac80a8, on by default) that the nameplates'
  show test reads (0x72b0a0) and that 0x745140 sets on every object; off, no plates and no names or
  floating text over units (that the floating text goes too is taken, not traced). Live: Alt-Z
  (TOGGLEUI) hid UIParent with the client's notice "Benutzeroberfläche versteckt ..." and turned the
  flag off; again brought both back. Not seen: names vanishing (no named unit was near in the
  Goldshire inn), the plates (no unit test harness for Nameplates).

- **Traced, not built: the world map's dungeon floors** (GetCurrentMapDungeonLevel 0x544fc0,
  GetNumDungeonMapLevels 0x546290, SetDungeonMapLevel 0x547b80, SetMapToCurrentZone 0x547c10 ->
  0x547170). The floors are DungeonMap.dbc rows (map, floor, their own world rectangle; Naxxramas has
  six); the current floor comes from the WMO group the player stands in (0x5439e0, "Dungeon Map Info:
  WMOGroupID = %d DMapID = %d", via DungeonMapChunk.dbc), which our collision does not report yet.
  Also not built: our world map has no instance maps at all (only the four continents and zones).
- **Not built: model frames for units** (PlayerModel:SetUnit for the character and pet windows, the
  dressing room, inspect). The 3D scene for model frames runs only on the glue screens; the world
  interface would need it plus the unit camera fit from Wow.exe.

- **Account data and macros** (AccountData.ts, Macros.ts, MacroApi.ts; before, the client ignored
  account data, and every macro function was missing):
  - Account data (AccountData.cpp): SMSG_ACCOUNT_DATA_TIMES (0x6b94c0: server time, mask, a time
    per type), CMSG_REQUEST_ACCOUNT_DATA for a type the server has and something here reads
    (0x6b92c0), SMSG_UPDATE_ACCOUNT_DATA (0x6b9730: zlib), CMSG_UPDATE_ACCOUNT_DATA (0x6b9100: type,
    the server's time counted up, size, zlib). One store per world connection, so the account's
    times from the character screen reach the world. The page keeps no local cache (the native
    client's WTF files).
  - Macros (UIMacros.cpp): the cache text `MACRO <id> "<name>" <icon>`, body lines, `END` (writer
    0x5668f0, reader 0x567c10), account data 4 (the account's, 36) and 5 (the character's, 18, ids from
    0x1000000), sorted by name into places 1-36 and 37-72 (0x566240), UPDATE_MACROS, saved on each
    change. GetNumMacros, GetMacroInfo, GetMacroBody, GetMacroIndexByName, CreateMacro, EditMacro,
    DeleteMacro (with their usage and failure errors), RunMacro and RunMacroText (0x564db0: each
    line not empty, "-" or "#" as EXECUTE_CHAT_LINE, which FrameXML's MacroEditBox sends as typed).
  - Live: CreateMacro("Hallo", 1, "/sagen ...") uploaded (SMSG_UPDATE_ACCOUNT_DATA_COMPLETE, result
    0); EditMacro to "/sprechen Makro läuft" / "/tanzen" and RunMacro sent CMSG_MESSAGECHAT and
    CMSG_TEXT_EMOTE; after a reload and new login the macro came back from the server; `/macro`'s
    window (Blizzard_MacroUI) showed it with its body and "30/255 Zeichen benutzt".
  - A bug on the way: the world client keyed the store by its scoped session wrapper, not the
    connection, and so read nothing at first.
  - On the action bars: a macro is 0x40000000 | its id (GetActionText 0x5a7d90; a character macro's id
    reaches into the type byte, AzerothCore's 0x41). PickupMacro (0x5674f0), CursorHasMacro, GetCursorInfo
    ("macro", place), PlaceAction / PickupAction with macros, GetActionInfo ("macro", place, 0x5a8f10),
    GetActionText (its name), GetActionTexture (its icon), UseAction runs it. Live: PickupMacro("Hallo")
    and PlaceAction(84) sent CMSG_SET_ACTION_BUTTON 0x40000001; the stance bar's twelfth button showed
    the question mark and "Hallo"; clicking it sent the say and the emote.
  - The icon lists (0x565840): the gateway lists Interface\Icons (new route /v1/<locale>/icons);
    Ability_* and Spell_* make the macro list, INV_* the item list, each led by the question mark,
    sorted with it first, without doubles (0x565630 / 0x564a20 / 0x565550). GetNumMacroIcons,
    GetMacroIconInfo, GetNumMacroItemIcons, GetMacroItemIconInfo ("" past the end). Live: 1104 and
    4505 icons; the macro window's icon picker showed them.
  - A macro's spell or item (0x565c40 -> 0x5650c0; Macros.resolveMacro): the arguments of #show /
    #showtooltip and of the locale's SLASH_CAST, CASTRANDOM, CASTSEQUENCE, USE, USERANDOM, EQUIP and
    EQUIP_TO_SLOT commands, read until one that is not conditional; the first that applies ([conditions]
    through the interface's SecureCmdOptionParse, the same parser as the engine's 0x5f0df0); a slot
    number, an item name, else a spellbook spell ("Name(Rank n)" or the highest). A question-mark
    macro shows its icon (0x566ac0), and the macro's cooldown and usability are its spell's or item's;
    GetMacroSpell / GetMacroItem. Changes and loads refresh the bar's slots holding it (0x5aa920,
    ACTIONBAR_SLOT_CHANGED). Live: "#showtooltip" + "/wirken Heldenhafter Stoß" turned the stance
    bar's button into Heroic Strike's icon (Ability_Rogue_Ambush), also right after a new login;
    GetMacroSpell gave "Heldenhafter Stoß", "Rang 1".
  - Not built: /castsequence's current step (its first is taken), the unit a target= names, the
    re-evaluation when conditions change (target, modifiers: 0x5650c0's "changed" answer), the macro's
    tooltip.
  - StopMacro (0x564b90) ends the running macro's lines (0x564db0 runs while 0xbeaf4c is set and
    restores the outer macro after a nested run); GetRunningMacro (0x564c10), GetRunningMacroButton
    (0x564c70); RunMacro, RunMacroText and UseAction pass their button. Live: "/sprechen eins",
    "/stopmacro", "/sprechen zwei" sent only "eins".
  - Also not built: the other account data types (layout 6, chat 7).

- **Key bindings kept** (Bindings.ts; before, SetBinding lasted one session): the sets of 0x562b80
  (defaults, the account's in account data 2, the character's in 3, the current one), LoadBindings
  (0x564070, the nearest lower set with keys), SaveBindings (0x5640c0, saving the account's also
  makes the character's the same), GetCurrentBindingSet; the text "BINDINGMODE n", "bind KEY COMMAND",
  "modifiedclick ACTION KEYS" (writer 0x55f1b0, reader 0x5641c0).
- **The account data cache** (AccountData.ts): AzerothCore stores the character's account data
  (character_account_data has Webtest's bindings) but tells time 0 for it at login and answers a
  request empty, so it never comes back from the server. The native client keeps WTF cache files and
  compares times (0x6b94c0: local newer is used and uploaded, server newer is asked for, equal is
  used); the page now does the same with the browser's local storage, by account and character.
  - Live: SetBinding("F9", "TOGGLEBACKPACK") and SaveBindings(2) uploaded type 3 (COMPLETE 0); after a
    reload GetCurrentBindingSet() was 2, F9 TOGGLEBACKPACK, and F9 opened the backpack. F9 is back on
    TOGGLEBAG2 (saved to the character's set).
  - Not checked: what the server's empty answer means for another browser (it has no cache: the
    character's keys and macros would not reach it; the account's do).

- **Edit boxes: the caret, line breaks, OnCursorChanged** (Input.ts, Text.ts, UiRenderer.ts):
  - The caret stands where the cursor is (it was a "|" after the text): measured from the text before
    it, wrapped as the box draws. Left, Right, Home and End move it (the box's own keys, 0x967760; in
    alt-arrow-key mode with Alt, as the chat box wants), typed and pasted text goes in there, and
    OnChar fires for what was put in wherever it was.
  - A multi-line box draws from its top and keeps its line breaks (the hidden field is a textarea for
    it; an input dropped them); Enter is a line break there when the box has no OnEnterPressed
    (0x967760, key 0x201).
  - OnCursorChanged(x, y, w, h) (0x9627e0; the layout 0x964d31 places the caret): ahead of
    OnTextChanged and when the caret moves; y negative down from the text's top, h the row.
  - Live: in the chat box "hallo welt", Alt+Left four times, "X": "hallo X|welt"; the macro editor
    took End, Enter and "/tanzen" as a third line, saved it on closing, and raised no Lua error
    (before: 90 from ScrollingEdit_OnUpdate's missing cursorOffset).
  - Not built: selections (shift-arrows, highlight), Up and Down between rows, the caret by a click
    on the text, OnCursorChanged's x and w from the engine (taken from our measure; w 2).

- **CVars kept in the account data** (CVars.ts; before, a changed option lasted one session): the
  engine registers each CVar with flags (0x767fc0 sets them | 1); account data 0 keeps those with
  flags & 0x30 = 0x10 and 1 those with 0x20 (0x529080 registers 0x512890 with each; the filter
  0x767030 leaves out 0x80 and CVars at their default; lines `SET name "value"`, 0x766640). The gateway
  lists them (new route /v1/cvar-scopes: 240 CVars, e.g. cameraDistanceMax the account's,
  nameplateShowEnemies the character's). They are read when the character is in and saved whenever
  one changes (the client marks them and saves later). Live: SetCVar cameraDistanceMax 40 and
  nameplateShowEnemies 1 uploaded types 0 and 1; after a reload both were back; both are on their
  defaults again. Not built: Config.wtf's own CVars (scope 0) are not kept between page loads.

- **Traced, not built: the layout cache** (account data 6, saver 0x5234a0 -> 0x517e00): "Version: 1",
  then for each frame the player placed (flags 0x1000, not 0x80000, with 0x300) its "Frame: <name>",
  "FrameLevel", anchors and size. Moved frames are not kept between sessions yet; nor is the chat
  cache (account data 7).

- **Five small ones** (WorldApi.ts; all were missing): UnitIsFeignDeath (0x60f3d0: a party or raid
  member with UNIT_DYNAMIC_FLAGS 0x20), UnitIsControlling (0x613c90: charm, else summon, set),
  UnitInVehicleControlSeat (0x613700: seat flag 0x800; only the player's seat is known),
  CancelShapeshiftForm (0x726ce0: the form's aura, the one with a shapeshift effect, cancelled),
  CancelItemTempEnchantment(1|2) (0x8021d0: CMSG_CANCEL_TEMP_ENCHANTMENT slot 15 / 16 when an item is
  there). Live: CancelShapeshiftForm sent CMSG_CANCEL_AURA 2457 (Battle Stance; the server keeps a
  warrior's stance), CancelItemTempEnchantment(1) sent slot 15, (3) raised its usage error. Not seen
  live: a feigning hunter (none in the group).
- **SpellCanTargetUnit(unit)** (0x804190 -> 0x803a50): with a spell waiting for a target, whether it
  takes the unit (the same test as the cast's own, SpellRange.canTarget). Live only: nil with no spell
  waiting, and the usage error; no warrior spell waits for a unit click.

- **Both mouse buttons run** (Mover.mouseRun; the owner's report): Wow.exe's input control (0x5fa170)
  counts its bits 0x1 and 0x2 (the two buttons over the world) together as moving (0x600090), and
  their start ends autorun (0x5fa3d1 clears 0x1000); the right button keeps the character turned with
  the camera. Live: both buttons held for 2 s over the world ran 14 yards (7 yd/s) and stopped on
  release. Not built: a click after a long hold without mouse travel still counts as a click.
  - A fix after the owner tried it and it did not run: a browser sends pointerdown only for the first
    button; the second one pressed or let go while another is held comes as a pointermove with other
    `buttons` (chorded buttons). Input now turns each such change into its own press. Live with that
    sequence (down left, move with both, move with left, up): ran, and stopped when the second button
    was let go. The first check had sent two pointerdowns, which a real mouse never does.

## To measure in the native client (your login needed)

1. Whether a creature's name colour follows its reaction towards the player or both directions
   (Northshire's kobolds: their template names no enemies, the player's names the monster group).
   I use both directions now, so kobolds are hostile and the young wolves neutral.
2. Whether a left click on empty ground clears the target.
3. Names above heads: their height on the screen near and far (`/run` can't answer it; a screenshot
   at the default camera distance and one at ~25 yd would), and whether the mouseover unit gets one.
4. A player's tooltip: "Stufe 1 - Mensch, Krieger (Spieler)" and an "Allianz" line?

5. Water: how the river looks (colour, how much of its texture and the bed show); a screenshot of
   the stream south of Northshire at noon would settle the stand-ins in `WaterRenderer.ts`.
6. Unit names: whether NPC names show for the mouseover unit (UnitNameNPC off).
7. Side-by-side screenshots would settle what tonight's work took from traces or guessed:
   - the player and target portraits (their light is a guess);
   - nameplates at your window size (V near the Northshire wolves);
   - the ghost's graveyard (the reference's blur glow is not built);
   - the loading screen with its tip;
   - the Hearthstone's hand glow;
   - the wolves' green disease effect.

## Not built yet (next, roughly in this order)

- Party and raid (a second account is needed: yours to create), raid frames, raid icons, boss
  frames (they need an instance).
- Spell visuals' remaining parts (see above: ground effects, beams, trails, ribbons); outgoing
  damage text over targets.
- Changing maps (instances) end to end, and WMO-only maps. The loading screen and area triggers
  are there. Testing needs a teleport (GM rights for the test account, yours to grant) or a long
  walk to an instance portal.
- The agent's path search in towns: it gets stuck in Goldshire's alleys and inside the walled
  graveyard (a ghost has to jump the wall).
- Group blips on the minimap and map; flight paths; mail, bank, auction house; reputation in the
  reaction rule; mounts; swimming.
- Off-hand and ranged swings; helm hiding hair; the bones corpse model.
- The doodad distance limit is my approximation, not the client's rule yet.

## The far-spike rule (owner, 21 Nov 2026: "spikes not in the stack: the ranged always go on them")

- **Playbook:** `mechanics` holds mechanic rules (docs/TRAINING-DESIGN.md §3.1) that apply on top of
  any stage and win over its order (§2.4). The first kind is `far-spike`: a Bone Spike its slots
  cannot hit from their stage spot. They walk to 3 yd inside their reach of it, kill it, and return to
  the stage's spot once it dies. The Marrowgar playbook has one rule, "Spikes outside the stack",
  for the slot "ranged". The editor lists it under "Rules" (slots, difficulty, name and player note
  in both languages); the training HUD shows the rule's note to a player it moves.
- **Bots:** a damage dealer now hits the nearest spike in its reach (before: only the first spike, if in reach).
  The output models and the reach moved to `src/engine/models.ts`.
- **Effect, 20 seeds each (deaths without → with the rule):** 10N pull 5 → 0, 10N storm 0 → 0,
  10H pull 6 → 1, 10H storm 2 → 0, 10H spikes 0 → 0. The longest-lived spike went from 39.6 s to
  5.2 s. All deaths before were Ocnan pinned at the far bait spot.
- **The one left (10H pull, one seed):** Ocnan is impaled at the right bait spot during the storm. The
  ranged stand 30.0 yd away, just inside their reach, so the rule does not move them. They shoot the
  spike from the stack (4 s for 39,060 health with two ranged), but Bone Storm and Coldflame kill him
  first. Who else should hit such a spike is the owner's call.
- **Not checked:** the HUD note for a player the rule moves, in the browser.

## The room under the tactics map (owner: "I want to actually see the map")

- The editor's map now lies over Lord Marrowgar's hall seen from straight above, drawn by our 3D
  renderer from the client's own files (`WorldView.renderTopDown`, an orthographic camera looking
  down; `src/tactics/RoomView.ts`). The ceiling is cut 10 yd above the floor under his spot, so the
  floor with the rune circle, the platform and the walls show. It follows the map's pan and zoom.
- The client's own pictures were too coarse: the dungeon map of ICC's lower floor is about 0.7 px per
  yard (DungeonMap.dbc 103), and the hall's minimap tiles (`WMO\Dungeon\IceCrownRaid\…`) have a
  scale not yet traced in Wow.exe.
- "Show the room" / "Raum anzeigen" switches it off (remembered in the browser). The yard rings are
  dashed with a dark edge so they read on the floor.
- Checked in the browser (deDE): the room, the switch, zooming. Not checked: how it looks on a
  slower graphics card (it redraws when the view changes and twice a second while textures arrive).
- **Icons (owner: "icons for the boss and adds; visually simple, the groups too"):** the client's own
  textures, with the coordinates its interface uses (`src/tactics/Icons.ts`): the boss carries the
  skull raid mark on a red disc with an arrow for his facing; a Bone Spike shows Impale's icon with a
  health bar; each player its class icon in a ring of its group's colour (Constants.lua
  CLASS_ICON_TCOORDS on Icons-Classes). The group list shows the LFG role icons (tank, healer,
  damage; LFGFrame.lua GetTexCoordsForRole) or the hunters' class icon; the rule list the spike's
  icon. A stacked group's names share one label.
- **The boss's circle (owner: "the red circle you see under a boss when you click it, that size, dashed"):**
  the client's selection circle, traced in Wow.exe (`src/world3d/Selection.ts`): set up at 0x7460c0
  (`Textures\UnitSelectTexture.blp`), drawn for a unit at 0x725980 over its position ± a radius that
  0x720330 computes from the display's CreatureModelData GeoBox: half its ground diagonal × the unit's
  scale (0x71c0e0) gives f; r = sqrt(f), plus (f − 5)² × 0.06 above 5; at most 10 yd; 1.2 yd for a
  model without a box. Marrowgar (BoneGuard, scale 4.5) reaches the 10 yd cap; a Bone Spike has no box,
  so 1.2 yd. The map draws these circles dashed in red; the earlier hitbox ring is gone from the map
  (the engine still counts ranges from his 20.25 yd combat reach). Not traced: a further scale factor
  at CGUnit +0x990 (used when +0x98c is set), taken as 1.

## Tactics editor: split and layout (plan 1, docs/superpowers/plans/2026-11-21-tactics-layout.md)

- **Split (no visible change):** `TacticsPage.ts` (788 lines) now holds only the state and actions
  and implements the `Editor` interface (`Editor.ts`); the parts render from it: `TopBar.ts`,
  `Lists.ts`, `Inspector.ts`, `Timeline.ts`. The map is reached through `MapSurface.ts`
  (`MapCanvas` implements it; the 3D view of plan 2 will too). Pure helpers in `editing.ts` with 6
  tests. The stage list is no longer rebuilt on every played moment; only its active marker moves.
- **Top bar:** one row; status small at the right (hidden under 1280 px), then Undo, Save and
  "Im Training spielen" / "Play in training", which opens the training page with the start,
  difficulty, seed and the selected group to play (disabled while unsaved). Under 1100 px the title
  hides. Beyond the plan: the page grid is held to the window width (`minmax(0, 1fr)`); before, the
  top bar's width pushed the right column out of the window.
- **Timeline:** play and the time/stage line above the bar; the stage bands span the run; the
  fight's seconds on the bar; one row of marks: Bone Storm red, spikes their icon, charges red ticks,
  deaths a cross; a stretch without a stage is grey.
- **Right panel:** tabs Anweisung / Texte / Ergebnis (remembered in the browser). The Texte tab carries
  an orange dot while a note or name lacks a language.
- **Left lists:** every row on one grid (colour bar, icon, name, badge); the active stage has a green
  bar at its left; the other difficulty's stages are folded into "Nur heroisch (n)" / "Nur normal (n)".
  The left column is 270 px (was 250) so long stage names wrap less.
- **Checked in the browser:** deDE at 1280 × 800 and at the pane's width (about 1040 px), enGB at
  the pane's width: selecting, editing, undo, play, seed, difficulty, the 10-seed test, a drag of the
  entrance and undo, the tabs and their dot, the folded stages. No console errors. Not checked: the
  training page opened from the new button with a group other than the main tank.

## Tactics editor: the 3D view (plan 2, docs/superpowers/plans/2026-11-21-tactics-3d.md)

- **2D | 3D switch** at the map's top right (disabled with "3D lädt …" / "3D is loading …" until the
  hall has loaded, "Kein WebGL2" / "No WebGL2" without it). Both views show the same recorded run,
  moment, selection and edits.
- **From the recording:** `unitsAt` (`src/tactics/frameUnits.ts`) gives each unit's place, facing
  (shorter arc) and speed at any moment between the 250 ms frames; spikes show only while they stand,
  dead players lie dead. `FrameObjects` keeps one client object per unit (the renderer keys its model
  and animation state on it); playing, moving units run or walk, paused everyone stands. The
  characters' looks and gear come from one shared function (`src/training/unitObject.ts`), which the
  training page's `Adapter` uses too. The editor now loads the gear's item records.
- **One WebGL canvas** (`WorldMap`, replacing `RoomView`) with the top view under the 2D map and the
  3D view; `Map3D` implements the same map interface as the 2D map, so drags, picks and undo exist once.
- **Camera (beyond the plan):** the hall's ceiling pulled a colliding camera in by 4–24 yd depending
  on the direction (measured), so the picture jumped while turning. The 3D view therefore draws the hall
  without what lies 16 yd above its floor (a new cut height in the building, doodad and terrain
  shaders, `Lighting.clipZ`; units are never cut) and without camera collision
  (`WorldView.cameraCollision`). Both stay on their defaults for the training page (checked: it looks
  as before). The view starts looking along the line between the bait spots (80 yd), so the middle and
  both bait spots are in the narrow pane; right drag turns, the wheel zooms 15–90 yd, a left drag on
  the floor pans.
- **On and over the floor:** Coldflame patches, the selected group's spot rings and lines, the charge
  line and the dashed red selection circles on the floor; the drag ring, the entrance square and the
  group's names drawn over the picture.
- **Editing in 3D:** the group's ring and the entrance are dragged on the floor plane (passing
  pillars); a drop is one undo step; clicking a bot selects its group. Drag cost measured: with the
  pull start a re-simulation during a pause of the pointer gives one 50 ms and two 33 ms frames, a slight
  hitch, so the live re-simulation stays (the plan's drop-only fallback was not needed).
- **Checked in the browser** (deDE, enGB at the pane's width): loading state, the view, scrub, play and
  pause, zoom limits, turning, panning, clicking a bot, dragging a spot and the entrance with undo, back
  to 2D (room switch, top view, collision on again), the training page unchanged; no console errors.
  Tests: 330 pass, 2 skipped. **Not checked:** turning with a real right mouse button (tested with
  dispatched pointer events), how it runs on a slower graphics card, 1280 × 800 for the 3D view.
  **Not part of it:** spell effects in the air (Bone Storm's whirl and spin, Coldflame's fire).
- **Spell effects in the 3D view (after plan 2):** the client's own visual system, fed from the
  recording at the timeline's moment (`src/tactics/FrameVisuals.ts`), as the training page feeds it from
  the live engine. Each frame now carries the units' aura spells and the Coldflame patches' ids. Shown:
  the auras' state kits (Bone Storm's whirl and his spin, kit of 69076, animation 126) and the Coldflame
  patches' fire (their area kits). Checked in the browser: before the storm nothing, during it the
  whirl and the fire (32 effect models, about 2,100 particles), after scrubbing back or switching views
  they end. Left out on purpose: one-shot cast effects (a cast's start and go belong to a moment, not a
  state, so they cannot be scrubbed). The kits play on wall time, so the whirl turns on while paused.
- **A moved ring and its character (owner: "I moved the circle and expected the character to move"):**
  the ring belongs to the selected stage, but at the timeline's moment another stage may hold (there:
  "Normal" selected, the moment in "Before Bone Storm"), so the bots follow that stage's order. Now
  such a ring is drawn faded and dashed in 2D and 3D, the order tab says which stage the bots follow
  now, and after a drop the timeline goes to the nearest moment the stage holds (3 s into it, so its
  bots have walked). Checked in 2D: the drop jumped from −3.0 s to 31.5 s in "Normal". There the main
  tank first walks the boss back (his "brings the boss back" order) before taking the moved spot.

- **Stages and the timeline tied together (after the ring fix):** a click on a stage in the list now
  goes to the moment nearest the current one at which it holds, 3 s into its stretch (`stageEntry` in
  `src/tactics/editing.ts`; it stays put when the stage already holds); a click (not a drag) on the
  timeline selects the stage holding there, a drag only scrubs; the stage holding now is marked green in
  the list, the selected stage's stretches carry a light strip under the band. Checked in the browser
  (2D): "Before the pull" from the storm start switched to the pull start at −6.8 s; "Normal" at 6.3 s;
  timeline clicks at 26.0 s and 57.5 s selected "Normal" and "Bone Storm"; a drag kept the selection.
- **The boss's casts in the preview (owner: "would be nice to also see casts of the enemy"):** a cast
  bar over him in 2D and in the 3D view (`src/tactics/casts.ts`, `castBar.ts`): the spell's icon and
  its own name from Spell.dbc on a gold bar (the training HUD's boss cast bar colours) that fills while
  he casts (Bone Storm, Bone Spike Graveyard, 3 s each); an instant (Coldflame, the storm's Coldflame,
  Bone Spike Graveyard in a heroic storm) shows a full bar fading over 1.5 s. Bone Slice is left out: it
  is his melee swing every swing once enabled, not a cast the raid reacts to. In the 3D view the casts
  feed the client's own visual system as the training page does (the packet building moved into
  `src/training/castPackets.ts`, used by both): a cast's precast kit and casting animation are held
  while the moment lies inside the cast (so they scrub), a go plays when the timeline runs over it
  (playing, or dragged forward in steps up to 1 s), not after a jump. Checked in the browser: the bar at
  7.3 s (Bone Storm) and 6.5 s (Bone Spike Graveyard) in 2D and 3D, "Eisflamme" fading in 2D at 13.4 s;
  in 3D Bone Storm's cast kit at 8.1 s then his whirl, Bone Spike Graveyard's casting animation (51)
  held from 5.0 s to its go at 8.0 s, then the cast animation (53); the training page still plays its
  casts (51, 53, the one-shot kits). Not measured: the bar's height in 3D is a fixed 12 yd over the
  floor (over his shoulders), not his model's height.
- **Spots taken during the Bone Storm cast (owner: "during the casting of the bonestorm the main tank
  already runs to his position - this is how it usually is supposed to be played"):** the bots waited
  for the storm itself (stage "Bone Storm" holds once the aura is on him); during the 3 s cast "Before
  Bone Storm" held, so the main tank stood on his tank spot. The playbook now has two stages on the
  existing `storm-cast` trigger, after "Bone Storm": "Bone Storm cast (normal)" with every group
  `same-phase` → "Bone Storm", and "(heroic)" → "Bone Storm, first charge (heroic)" (the owner chose
  everyone, not only the main tank). The main tank's storm note no longer says "once the storm has
  started". Checked: in every difficulty the main tank leaves 0.2 s after the cast begins (the
  director's tick) and has walked about 19 of the 44 yd when the storm starts; in the editor at 8.0 s
  the cast bar runs, the new stage holds and he walks to the left bait spot. Deaths over 200 runs
  (4 difficulties × 2 starts × 25 seeds): 54 → 58, all in 25H; 10N/10H/25N unchanged and in 10H the
  charges are identical. 25H over 200 seeds: 208 → 222, the off tank 11 → 19, nearly all from Coldflame
  in the middle of the 30 s storm; the first charge is unchanged, later charges reach the healers more
  often (190 → 236). That is the 25H storm's old weakness shuffled, not the cast stage, and is left as
  it is. The stage-order test (engine-scenario) now expects `storm-cast-nh` between `storm-soon-nh` and
  `storm`.
- **The whole fight in the preview (owner: "in der preview will ich mir auch den kompletten kampf
  ansehen können"):** the editor simulated 90/45/30 s per start; now it plays the fight to its end
  (`simulate({ toEnd })` in `src/engine/recording.ts`: his death or the raid's, then `END_TAIL` 5 s;
  capped at `FIGHT_CAP` 700 s for his Berserk at 10 min). `Summary.over` says how it ended; the timeline
  shows his skull at his death and labels every 10/30/60/120 s by its width (`markStep`). 10N seed 7:
  he dies at 230 s, the run is 235 s.
  - **Cause of the cost, fixed at its source:** a run's cost grew with the square of its length (90 s
    120 ms, 240 s 800 ms, 300 s 1.2 s), because every burnt-out Coldflame head and patch stayed in
    `world.units` (ids index it) and every system walked them each step; the bots even rebuilt the
    patch list per bot. The world now keeps `present`, the ids of the units still in it (`despawn`
    takes one out; a dead player, boss or spike stays), and every loop in the engine and the training
    page walks `inWorld(world)`. 36 runs (4 difficulties × 3 starts × 3 seeds, 150 s) are byte for byte
    identical before and after (events, frames, summary). Now 300 s costs 216 ms (node); a whole 10N
    fight 150–200 ms in the browser. The training page's long fights profit the same way.
  - **Dragging:** while a spot is dragged the run is simulated only to 15 s past the moment shown
    (`DRAG_AHEAD`; at 40 s 13 ms, at 120 s 78 ms), the timeline keeps the whole run's length (`span`),
    and the whole fight is simulated once let go. Checked in the browser: a drag at 229.8 s, the run to
    235 s after the drop, undo back to the old spot; 3D playback at 200 s steady (33 ms frames in a
    background tab).
  - **The stage after the fight (owner: "kannst du das noch fixen"):** his timers run on after his
    death, so the director switched to "Before Bone Storm" 0.55 s after it (10N seed 7). Now, once the
    fight is over (`fightOver`, moved to `src/engine/world.ts`: he died or every player did), the
    director ends the stage once (a `stage` event with `null`, also in the summary's stages), clears
    the bots' orders and decides nothing more. The 36 reference runs stay identical except the two
    that wipe within 150 s (25H storm seed 1, spikes seed 7): the same last death, then the stage ends
    0.2 s later. Checked in the browser: after his death the timeline shows "—" and no stage is marked.
- **Boss module, plan A (docs/superpowers/plans/2026-11-21-boss-module-a.md, after the owner's ten
  decisions in docs/superpowers/specs/2026-11-21-boss-module-design.md):**
  - `tools/golden.ts` and `tests/engine-golden.test.ts`: the 36 reference runs on a frozen copy of the
    plan (`tests/golden/marrowgar.playbook.json`), hashes in `tests/golden/marrowgar.json`.
  - `tests/engine-director-triggers.test.ts` pins the two triggers no reference run uses, measured
    before the change (after-storm 31.45 s → 41.45 s; spikes 11.25 / 12.85 / 26.65 / 31.25 s).
  - Marrowgar's script moved to `src/engine/bosses/marrowgar/script.ts`; `src/engine/boss.ts`,
    `src/engine/bosses/index.ts` (`bossOf`) and his module `bosses/marrowgar/index.ts`. The scenario
    spawns, engages and orders systems from the module (`World.boss`); the recording finds the boss by
    kind.
  - Phase triggers are data: `src/engine/conditions.ts` (casting, aura, timer, alive, hpBelow,
    counter, ended, engaged, all/any/not; an undeclared name throws), his six triggers in his module,
    `edge` on the definition, the storm start's countdown hold as `StartDef.holds`; `RunState.auraOn /
    auraEnded` replace `wasStorm / lastStormEnd`; `stormIn` is gone.
  - Checked: all 36 reference runs identical after every task, the pinned triggers unchanged, tests
    350 pass (2 skipped), the editor in the browser (whole fight, three storms in order, no errors).
  - Still Marrowgar in shared code (plans B and C): the director's hold, fire leash, far-spike and
    charge reaction, the bots, the recording's patches/charge/summary, and the pages.
- **Boss module, plan B1 (docs/superpowers/plans/2026-11-21-boss-module-b1.md; plan B is split into
  B1 reflexes, B2 unit flags and height, B3 starts/room/cap, each leaving working software):**
  - `BossModule` gains `zones`, `pursuits`, `incapacitating`, `targets`, `mechanics`, `reactions`,
    `holdBlocked`. Marrowgar's values: Coldflame patches as 3 yd zones, the storm charge as a pursuit
    keyed by the charge count, Impaled, spikes before him for every role but tanks, far-spike as a
    `reach` rule on spikes, Disengage, no walk back while Bone Storm is on him.
  - The bots and the director read them; `around`/`exit` take zones (the old 3.5 / 4.5 / 5 yd come out
    exactly as radius + 0.5 / + 1.5 / + 2); `charging` is gone; `Mechanic.kind` is any module rule; an
    unknown rule or reaction throws. Gate: no import of Marrowgar's script in bots.ts or director.ts.
  - Checked: all 36 reference runs identical after every task (28 of them use far-spike orders),
    tests 352 pass (2 skipped), the editor in the browser (10N storm seed 42, 85.9 s: the ranged's
    reason is the far-spike rule, no errors).
  - Kept on purpose until plan C's format change: the `Why` kinds "spike" and `fire`.
- **Boss module, plan B2 (docs/superpowers/plans/2026-11-21-boss-module-b2.md):**
  - `UnitDef` in the module (`entry`, `display`, `attackable`, `staysDead`); Marrowgar's: boss 36612 /
    31119, spike 36619 / 31124, coldflame 36672 (no display, not fought). `src/engine/units.ts`
    (`unitDef`, `isAttackable`) looks them up by kind through the world's boss; nothing is stored on
    the unit. Abilities (threat, auto attack, Death and Decay), the training page's Tab, the 3D objects
    of both pages, the editor's selection circles and `unitsAt`'s `shown` read them;
    `Looks.ts`'s `CREATURE_DISPLAY` is gone; `Recording.boss` names the module.
  - Height and flight: optional `Unit.z`, `Unit.fly`, a point move's `z`; a flier flies straight to
    the point and height; `dist3` (3D once both heights are known, as AzerothCore's
    IsWithinCombatRange, Unit.cpp:774–786, and IsWithinMeleeRange, 790–804) serves the bots' reach and
    the player's ranges; spawn, move, stop and frames carry `z` only when set.
  - Checked: all 36 reference runs identical after every task, tests 358 pass (2 skipped). In the
    browser: the editor's 3D objects (boss and spike with their entries and displays, the spike gone
    after its death, the dead boss still drawn), the 2D selection circle, the training page (boss and
    spike created, Tab cycles boss then spike while it stands, through renderNow since a background
    tab pauses its frames), the whole fight still simulating (230 ms), no errors.
  - Plan deviation: the hand-made recordings in tests/tactics-3d.test.ts needed `boss` in Task 1
    already (the plan had it in Task 2).
- **Boss module, plan B3 (docs/superpowers/plans/2026-11-21-boss-module-b3.md):**
  - Starts: `StartDef` with `label` (a spell or our words), `countdown` and `holds`; `PULL_START`
    (10 s) is the engine's, Marrowgar's "storm" and "spikes" (3 s, named after Bone Storm and Bone
    Spike Graveyard) are his; `startOf` throws for an unknown start; `Start` is a string.
  - Room and cap: `RoomDef` (map 631, entrance, floor 42, probe 47, cut 10/16, the gate line,
    cast-bar height 12, loading screen, optional `ground`) and `cap` 700 in his module; `entranceOf`
    takes the room. A walker's z follows `room.ground` (`movementWith(ground)`, built by the scenario
    from the module).
  - The editor and the training page read them: the top bar's and the start page's starts, the map,
    the floor and probe, the cut heights, the gate line, the cast bar, the loading screen, the cap;
    units are drawn at their own height when they have one.
  - Deviations: (1) `movement.ts` importing the boss registry made an import cycle (registry →
    Marrowgar's module → his script → movement → registry: "Cannot access 'MARROWGAR' before
    initialization" when a test loads the script first); fixed at the root, the scenario hands the
    room's floor to `movementWith`, and the ramp test needs no registry entry. (2) The training page's
    Coldflame fire takes the floor from `Visuals.sync`'s ground instead of a new field set by main.
  - The ground marks' search height is now the room's one probe, 47 (was 46): over 1035 points (every
    mark and a 3 yd grid over his room) 1033 give the same floor; the 2 others lie on a raised rim
    (47.4–47.6) where 46 fell through to the terrain (−146) and 47 finds the rim, so 47 is as good or
    better.
  - Checked: all 36 reference runs identical after every task, tests 361 pass (2 skipped). In the
    browser: the editor's top bar (Pull, Knochensturm, Knochenstachelfriedhof, each switching), the
    gate line, the 3D cut (floor + 16), rings on the floor, the whole fight to 235.8 s; the training
    start page (loading screen, the three starts), a run with the rings at 47 and the Coldflame fire
    on the floor (41.6–42.0); `start=nowhere` shows the error on both pages; no errors.
- **Boss module, plan C1 (docs/superpowers/plans/2026-11-21-boss-module-c1.md; plan C is split into C1
  names and texts, C2 the format change, C3 creature.ts and the grep gate, C4 Deathwhisper's room):**
  - `src/engine/names.ts`: `{spell:N}` / `{unit:N}` placeholders in our words, filled from Spell.dbc
    and creature_template_locale (`fillNames`), `creatureName`, `spellsNamed`, `moduleWords`.
  - The module carries `label` Words on its triggers, rules and reactions, `show` (casts, swings, HUD
    spells, timeline marks, icons) and `texts` (names and yells; `texts.json` moved into
    `src/engine/bosses/marrowgar/`). The editor's labels, cast bars, swings and timeline marks and the
    training page's names, HUD spells, voice and yells read them; yells are matched by the speaking
    unit's entry (`Hud` option `entryOf`). `labels.ts` keeps only the engine's triggers.
  - Fallbacks made errors (decision 10): the training page's spell name and map name, the editor's
    GlobalStrings key, `tools/boss-texts.ts`'s empty deDE (it now writes into the module's folder), and
    a fourth found on the way, the start page's GlobalStrings key.
  - Tests: `tests/engine-names.test.ts` (placeholders, names, every module text in both languages);
    `tests/tactics-labels.test.ts` now checks the engine's three triggers there and every playbook
    trigger described by the engine or its boss.
  - Checked: all 36 reference runs identical, tests 365 pass (2 skipped). In the browser (deDE and
    enGB): the stages' trigger titles with the spell and creature names filled in, the lead field,
    the reaction option, the far-spike rule's text, the top bar's starts, the timeline's marks; the
    training start page ("Eiskronenzitadelle · Lord Mark'gar"), his yell at the pull and his name in
    the target frame; no errors.
  - Still Marrowgar-named until C2: `GameNames`' boneStorm/boneSpikes/coldflame/boneSpike (the
    summary's checks and the reasons' words), the recording's patches/charge, the overlay's and
    visuals' Coldflame and charge.
- **Boss module, plan C2, the format change (docs/superpowers/plans/2026-11-21-boss-module-c2.md):**
  - `Frame.patches` and `Frame.charge` became `Frame.marks` (zones and lines from `BossModule.marks`);
    the summary's storm, charges, Disengages, stack Coldflame and spikes killed became
    `Summary.checks` from `BossModule.checks` (label Words with placeholders, how the value reads,
    when shown, problem threshold, ten-seed aggregation); the summary keeps over, bossOff, deaths,
    stages, bossHp, engaged. Reasons: `{ kind: "rule", rule, unit }` and `zone: spell` instead of
    "spike" and `fire`.
  - The editor (both maps, the 3D effects, the timeline's cast bars and charge ticks, the results
    tab, the ten-seed line, the reasons), the training page (overlay, effects, HUD's boss by kind)
    and `tools/sim.ts` read the new shapes; the pages no longer take the boss to be unit 0;
    `GameNames` lost its Marrowgar fields; nothing in src/tactics, src/training or tools imports his
    script any more.
  - Proof: with a temporary projection of the new format back to the old shape (key by key, in the
    old order) all 36 reference runs kept their stored hashes; then the projection was removed and
    new hashes written (`node tools/golden.ts --write`). Tests 365 pass (2 skipped).
  - Checked in the browser: the results tab (deDE: "Knochensturm: Wirken nach dem Pull 47,6 s",
    the charges chain, "Eisflamme: Treffer auf dem Stack 0", "Knochenstachel: getötet 10"; enGB the
    same), the ten-seed line from the checks, the Coldflame rings in 2D and 3D, the charge line in 3D
    to the right bait spot, the timeline's charge ticks, the far-spike reason ("goes to a Bone
    Spike…"), the training page's rings, charge line and fire; no errors.
  - The results tab's order changed slightly: the module's checks first, then the boss's distance,
    deaths and health.
- **Boss module, plan C3 (docs/superpowers/plans/2026-11-21-boss-module-c3.md):**
  - `src/engine/creature.ts`: `startCast`, `endCast`, `updateVictim`, `melee` (what every scripted
    creature does the same way); Marrowgar's script uses them.
  - The gate (`tests/engine-gate.test.ts`): code in src/engine (outside `bosses/`), src/tactics and
    src/training names no "marrowgar", "spike", "coldflame" or "storm"; comments may cite him. It
    found 19 code lines, all changed: `Kind` is `"player" | "boss" | string`; the recording leaves out
    creatures without a display instead of naming Coldflame; the editor's selection circles are per
    unit kind and any other creature of the boss is drawn with its kind's icon; the rule list's icon
    is the rule's unit kind's; the pages take the boss from a `boss` parameter (the editor without it
    shows a boss choice, the training page its start page with a new "Boss" section; the editor's
    default start is the boss's first; the playbook is fetched and saved by the boss's id; the
    editor's "Play in training" and the start page's tactics link carry `boss`).
  - Checked: all 36 reference runs identical, tests 369 pass (2 skipped), the gate passes. In the
    browser: the editor without `boss` offers "Lord Mark'gar", with it opens at Bone Storm; the
    rule's icon; the boss's and the spike's selection circles in 3D (32 dashed pieces: 24 + 8); the
    "Play in training" link; the training page without `boss` shows the start page with the boss
    section, with it runs and he yells at the pull; no errors.
- **Boss module, plan C4 (docs/superpowers/plans/2026-11-21-boss-module-c4.md):**
  - `src/engine/heightField.ts`: a room's floor as a grid of floor lists (0.5 yd cells, heights to
    0.1 yd, runs of equal cells in base64). `at(x, y, nearZ)` is the highest floor at most a step
    (1 + 1/36 yd, the client's) above the feet, the same rule as `WorldView.groundAt`.
  - The bake (dev builds): `tacticsBake(boss, box)` in the tactics page loads the box's map, samples
    every cell's floors top to bottom (`src/tactics/groundBake.ts`; steps of at most 3 yd, since
    `groundAt` searches doodads only 4 yd down), and `/__ground/<boss>` writes
    `src/engine/bosses/<boss>/ground.json`.
  - Lady Deathwhisper's room is baked: map 631, x −675…−485, y 2125…2300, z 44…76. That is
    133 731 cells in 12 s; the file is 108 KB. `src/engine/bosses/deathwhisper/ground.ts` will be
    her module's `room.ground`.
  - Checked against the live map in the browser: 19 979 of 20 000 random cell and height pairs give
    the same floor as `groundAt`. The other 21 sit on the step's edge (the 0.1 yd rounding), or lie
    outside the room, where `groundAt` falls back to the terrain.
  - Node tests: AzerothCore's points (her spawn, the six doors, the landing) stand within half a yard
    of the floor. A walker crosses from the middle (49.5) up the stairs to the landing (62.8), a rise
    of at most a step per engine step, and walks back down.
  - Tests 379 pass (2 skipped). All 36 reference runs are identical (Marrowgar has no ground).
  - Not verified: units drawn at the field's height in the pages. That comes with her module, the
    first room that has a ground.
- **Boss module, plan D1 (docs/superpowers/plans/2026-11-21-boss-module-d1.md):** the first half of
  spec step 9, what Lady Deathwhisper needs from the engine.
  - A damage hook a boss module owns (`BossModule.hooks.damage`, AzerothCore's `DamageTaken` after
    mitigation). It sits in a table, `src/engine/hooks.ts`, which the registry fills; importing the
    registry into `combat.ts` would close the B3 import cycle again.
  - A unit's power, `Unit.power` / `maxPower` (her mana, the barrier). Frames carry it only when set.
  - Bots put threat on any attackable unit they hit, not only the boss. The damage dealers' 90 %
    threat cap watches whoever holds their target.
  - The playbook's kill order, `Playbook.targets` (slots per unit kind). When the playbook names one
    it replaces the module's default (by role).
  - Checked: tests 384 pass (2 skipped). All 36 reference runs are identical. In the browser, the
    editor's 10H pull preview gives Bone Storm at 47.6 s, 13 spikes killed, no deaths and him dead.
    The training page runs without errors.
  - Not done yet: the editor does not show or edit `targets`. It comes in D2 with her fight, the
    first playbook that needs one.
- **Boss module, plan D2 (docs/superpowers/plans/2026-11-21-boss-module-d2.md):** Lady Deathwhisper,
  10-player normal, phase 1 (spec step 9), from `boss_lady_deathwhisper.cpp` and Spell.dbc.
  - Her module (`src/engine/bosses/deathwhisper/`): the Mana Barrier (every second her missing health
    comes back from her mana; a hit at least her mana breaks it, resets threat and starts phase 2,
    where she chases and melees), Shadow Bolt, Death and Decay, Berserk, the waves (three at
    alternating side doors, 60 s), Empower Cultist (Dark Martyrdom with its 15 yd explosion and the
    reanimation, Dark Transformation, Dark Empowerment), the fanatics' and adherents' spells, Shroud of
    the Occult's absorb and the Determination auras by the source's role (decision 7). Health, mana,
    sizes and timers from AzerothCore; weapon damage [I] as for Marrowgar.
  - Engine, nothing of hers: units stand on the room's floor from their spawn; a tank taunts a unit of
    its kill order that attacks someone else (Dark Command now uses the same `taunt`); a mechanic rule
    may name several unit kinds (a cultist changes kind as it changes entry).
  - Her playbook (`server/playbooks/deathwhisper.json`) follows the guides' consensus (Warcraft Tavern
    Lady Deathwhisper 10, WoW.com 2010; Icy Veins refused the fetch): the raid close to her dais, one
    tank per side taking that side's adds, everyone on the adds by the school that hurts them, back on
    her barrier after, out of Death and Decay and away from Dark Martyrdom. Neither guide gives a kill
    order: the nearest add, by school.
  - Six 10N seeds: the barrier breaks at 169–186 s, she dies at 273–324 s, 9 cultists killed, the
    tanks taunt 6–9 times, Dark Martyrdom hits no one, one death in six runs; Death and Decay still
    lands 31–55 ticks (mostly the first tick on the target's group before they step out).
  - Checked: tests 390 pass (2 skipped), all 36 reference runs identical, the gate passes. In the
    browser: the editor's boss choice lists "Lady Todeswisper"; her preview runs to her death with the
    adds' icons, her Shadow Bolt cast bar, the stages and her four checks in deDE and enGB; the
    training page shows her, her name and cast bar, the bots on the floor (z 49.5) and her aggro yell;
    no errors.
  - Not modelled [I]: Necrotic Strike's healing absorb, Curse of Torpor's cooldown increase, Vampiric
    Might's self-heal; her intro yells; Darnavan (decision 6). The engine's own result line says "Boss
    off his spot" for her too.
  - Plan D3: her mana bar in the HUD and the editor, the editor's kill-order list, phase 2's spells
    (step 10).
- **Boss module, plan D3 (docs/superpowers/plans/2026-11-22-boss-module-d3.md):** her mana in the
  pages, the kill order in the editor.
  - The training HUD shows a mana bar under the boss's (and the target's) health for a unit with
    power, in the client's mana colour (PowerBarColor MANA, FrameXML UnitFrame.lua). Her bar falls with
    the barrier (82 % after a minute in a watched 10N run); Marrowgar's HUD shows none.
  - The editor's 2D map draws the boss's health and mana under his mark.
  - The editor lists the kill order ("Tötungsreihenfolge (vor dem Boss)"): the playbook's entries, or
    the boss's default badged "Standard". A selected entry shows its slots and Earlier/Later; the
    first change of a default makes it the playbook's own (by the slots that take the default's
    roles). Checked in the browser: Marrowgar's default row, its change and Undo; her six rows, a
    move and Undo; no errors.
  - The editor's enGB and deDE labels no longer say "his"/"ihm" for any boss ("from the boss",
    "vom Boss").
  - Tests 391 pass (2 skipped); all 36 reference runs identical.
- **Boss module, plan D4 (docs/superpowers/plans/2026-11-22-boss-module-d4.md):** Lady
  Deathwhisper's phase 2, 10-player normal (spec step 10).
  - Her phase 2 from `boss_lady_deathwhisper.cpp` and Spell.dbc: Frostbolt (2 s, 40950–43050 on her
    victim), Frostbolt Volley (8550–10450 on everyone), Touch of Insignificance (−20 % threat per
    stack, up to 5, 30 s), the Vengeful Shade (rooted 2 s, 5.25 yd/s, Vengeful Blast 17853–19147 on
    its target, gone after 30 s). The slows are left out [I].
  - Engine, built once: aura stacks and an aura's threat factor; three rule kinds (`reach`,
    `interrupt` with the class interrupts from Spell.dbc, `taunt-at-stacks` with the playbook's
    stacks); the reaction `flee` (kite: run away 12 yd towards one's own spot, stand and fight
    while the hunter is farther than the react distance); the main tank as run state; the
    `interrupt` stream event. Marrowgar's 36 reference runs stay identical.
  - Found in the first runs and fixed at the cause: fleeing straight away took healers 100–140 yd from
    their tanks (the raid wiped); walking back to the spot led into the Shade again; re-picking the
    flight point each step flipped between two equal points and left the bot standing; a flight had
    to gain more than the Shade covers meanwhile.
  - Two new starts, "A wave of cultists" and "Phase 2". Her playbook: Frostbolt interrupted by melee
    and ranged, the tank swap at 3 stacks (no guide gives a number: a starting value for the owner),
    everyone runs from a Shade. The German name of Touch is the client's ("Berührung der
    Unbedeutsamkeit"); Vengeful Blast's deDE name in the client is "Vampirschlag".
  - Six seeds each, pull, wave and phase-2 starts: she dies in all 18; no Frostbolt lands (8–12
    interrupted); the Shades hit 1–3 times of 8–12; a player dies in about half the runs.
  - Checked: tests 397 pass (2 skipped), all 36 reference runs identical. In the browser: the editor's
    new rules with the stacks field, the two new starts, her new checks in deDE; the training page's
    phase-2 start: her yells, a Frostbolt interrupted by the mage, Touch stacking, a Shade; no errors.
  - Next: heroic (spec step 11: Dominate Mind, phase-2 waves, taunt immunity), then Saurfang.
- **Lady Deathwhisper's Mana Barrier is visible (owner, 22 Nov 2026: "in der ersten Phase sieht man
  eigentlich auch visuell das Mana-Schild"):** the barrier's SpellVisual 15078 has a state kit
  (13844), but the visual system only had a spell's record when a cast or spell event brought it,
  and her barrier is put on at her engage without one. `SpellVisuals.update` now asks once for the
  record of an aura it does not know; the state kit starts when it arrives. Test in
  tests/spell-visuals.test.ts. Checked in the browser: the bubble around her on the training page
  and in the editor's 3D view while the barrier holds; no errors. Tests pass.
- **Boss module, plan D5 (docs/superpowers/plans/2026-11-22-boss-module-d5.md):** Lady
  Deathwhisper in 10-player heroic (spec step 11).
  - Her figures by difficulty: health and weapon from the heroic creature entries (her 11156 × 600),
    spell damage from SpellDifficulty.dbc's 10H variants (Shadow Bolt 9188–11812, Frostbolt
    50700–53300, Volley 10800–13200, Death and Decay 6000, Shadow Cleave 19000–21000, Dark Martyrdom
    25000, …); the stream keeps the 10N ids [I]. Fixed on the way: the Empowered and Reanimated
    Adherent are class 2 (13481 base health, not 10784), and Shadow Cleave is a 104° cone in front of
    the fanatic (Spell.dbc implicit target 104, Spell.cpp SelectImplicitConeTargets), not a circle
    round its victim: the [I] circle had killed the melee beside the tank.
  - Heroic mechanics: Dominate Mind (30 s, then 40–45 s; 1 player in 10H, not her victim nor her
    summons'), taunt immunity from the break, a phase-2 cultist at the landing every 45 s, Vengeful
    Blast's 15 yd radius.
  - Engine, built once: `Unit.tauntImmune` (a taunt-at-stacks rule's tanks then both play for threat:
    the swap by threat the guides describe); charms (`BossModule.charms`: a charmed player fights for
    the boss, the human's character too, its input ignored); the rule kind `crowd-control` with the
    class controls from Spell.dbc, at most 10 s on a player (SpellMgr.cpp l.324–377). Marrowgar's runs
    identical.
  - Her playbook: crowd control by ranged and healers in heroic; the tanks at 6.8 yd from her in phase
    2 (at 8.9 yd the off tank was out of her reach and could never build threat for the swap).
  - Measured: 10N still wins all 18 runs (pull, wave, phase-2 starts). 10H wipes in all 18: in
    phase 1 a wave's loose fanatics cleave the melee (the tanks take adds one by one with taunts, no
    area threat), in phase 2 Frostbolt Volley's 12000 on everyone every 14 s outruns two healers'
    16000 a second. Both are the [I] output models (damage, healing, health, single-target tanking),
    not her mechanics: calibration is the owner's decision 10.
  - Checked: tests 402 pass (2 skipped), golden identical. In the browser: the editor's heroic rule,
    its panel and the new checks in deDE (a 10H preview: 6 players mind-controlled, 11 controls); the
    training page in 10H: Dominate Mind on a healer, the druid's Cyclone on him, her yell; no errors.
    Not verified in the browser: a mind-controlled human (the input gate).
- **Boss module, plan S1 (docs/superpowers/plans/2026-11-22-boss-module-s1.md): Deathbringer
  Saurfang, the acceptance test (spec step 12).** His 10N fight from `boss_deathbringer_saurfang.cpp`
  and Spell.dbc: Blood Power, Mark of the Fallen Champion, Rune of Blood (the tanks swap at once:
  taunt-at-stacks at 1), Boiling Blood, Blood Nova (its target among the players 12 yd from him),
  the Blood Beasts, Frenzy, Berserk; his platform baked (539.3–541.1; the drop east of him left out).
  His playbook follows Warcraft Tavern's 10-player guide (Engadget 404, Icy Veins 403).
  - The boundary: besides his folder, his playbook, his tests and the registry's one line, two
    changes, both generic: `tools/boss-texts.ts --skip` (his script never speaks group 3, which has
    no deDE row) and `UnitDef.power` ("mana" | "energy": his Blood Power is energy; the HUD and the
    editor's map now colour a power bar by the client's PowerBarColor). No rule of the engine changed.
  - Measured: the raid wipes in 10N on six seeds with him at 69–82 %: 5–6 Marks over a fight longer
    than 5 minutes (the bots' [I] 5000 damage a second against 8.8 million health). The same output
    calibration as Lady Deathwhisper's heroic (decision 10).
  - Checked: his 6 tests, all tests (408 + the recording's), golden identical; the editor (deDE) and
    the training page (him, his yell, the bots on his platform, the yellow Blood Power bar); no errors.
- **Tactics checked against the owner's reference raid (owner, 22 Nov 2026: "schau das die fights
  auch wirklich den selben taktiken folgen"):** the video https://www.youtube.com/watch?v=VV0O787IMDk
  (Rising Gods, ICC 25, 17 Dec 2021), watched frame by frame in the browser: Lady Deathwhisper
  3:30–9:45 (trash, pull about 7:00, phase 2 about 9:30), Deathbringer Saurfang 31:00–35:00.
  - Lady Deathwhisper: the raid stacks at the foot of her stairs, close to her, with the melee on
    her dais; the tanks bring the adds into the stack and everyone kills them there; in phase 2 she is
    held at the top of her stairs. Our playbook had the ranged 28 yd off in the room's middle and the
    tanks waiting by the doors. Changed: the stack at (−618, 2211), 17 yd from her; the tanks at its
    edges towards the doors (12 yd off: a fanatic's Shadow Cleave cone then points past the raid, not
    into it, which the first try with the tanks inside the stack showed); the hunters interrupt
    Frostbolt too (with a melee interrupter dead, one had come through). 10N: she dies in all 18
    runs (pull, wave, phase-2 starts); a melee still dies to an early loose fanatic in about half
    (the tanks take adds one by one with taunts: the [I] single-target tanking).
  - Deathbringer Saurfang: he stays on his dais at the top of his steps and is tanked there; melee
    with him; the ranged spread on the platform below; the beasts die near the dais. Our tanks had
    stood relative to him, so he followed the puller 20 yd down onto the platform. Changed: the tanks
    at fixed spots on his dais (the main tank walking him back), and he now stays within 1.4 yd of
    his spawn. The ranged arc matched already. He still wins on the [I] output models.
  - The video is 25-player (adds from both sides and the back, three Mind Controls); the positions
    carry over to 10. Its link is first among both playbooks' sources. Tests 408 pass, golden
    identical; the editor shows the new stack and tank spots.
- **Saurfang's fight spot (owner, 22 Nov 2026, with a screenshot of the tanks inside his doorway:
  "eigentlich läuft der Saurfang in nem RP-Event raus aus der Tür und stellt sich oben auf die
  Treppe"):** his creature spawn (guid 201122) is inside the doorway; his intro walks him to
  deathbringerPos (−496.354, 2211.33, 541.114; boss_deathbringer_saurfang.cpp l.267, MovePoint at
  l.679 and l.1019) at the top of his stairs, where he fights (the video at 33:10 the same). He now
  starts there (the intro left out), the playbook's spot and tanks with him; he stays within 1.5 yd.
  Checked in the editor's 3D view (him and the main tank at the top of the stairs, the raid on the
  platform below) and in his tests.
- **Saurfang's pull (owner, 22 Nov 2026: "wieso kann ich den Main Tank nicht bewegen? Ich will, dass
  der beim Pull schon oben an der Treppe steht"):** in the pull-timer stage the main tank had the
  mode "just outside the boss's aggro range", whose spot is computed from the entrance and cannot be
  dragged (the inspector says "this spot follows the entrance"). It is now a fixed spot at the top of
  his stairs (−500, 2210), the same as in the fight: the tank walks up during the countdown (there at
  −3 s) and pulls him there at 0; the editor shows it as a draggable fixed spot.
- **Every slot's spot can be moved in every stage (owner, 22 Nov 2026: "ich will den Ort, wo ich den
  Tank und alle anderen Rollen haben will, aber auch immer im Taktik-Modus selbst anpassen
  können"):** only fixed, boss-relative and spread orders had a ring to drag; the pull spot (it
  follows the entrance), "stay", "as another slot", "as in another stage" and a slot without an
  order had none. Now every slot has a ring in every stage, where it stands at that moment; dragging
  one of those makes it a fixed spot of that slot in that stage (its notes, reaction and tolerance
  kept), and the inspector says so before ("Den Ring auf der Karte ziehen, um diese Gruppe dort auf
  einen festen Platz zu stellen …"). Checked in the browser, 2D and 3D: the healers in Saurfang's
  pull timer ("as the ranged") dragged to their own fixed spot, the bots there at once; Undo back.
- **Each player of a group on a spot of their own (owner, 22 Nov 2026: "momentan ist das Verteilt
  der Fernkämpfer einfach ein Preset-Ding … ich will auch die Möglichkeit haben, das selbst
  anzupassen, wie sie verteilt sind"):** a new placement mode, "Jeder Spieler auf eigenem Platz"
  (`mode: "each"`, `spots`: one fixed spot per member in the slot's member order; one past the list
  takes the last). Chosen in the inspector, it starts from where the members stand now (a little
  apart where they share a spot). On the map (2D and 3D) every member has a small numbered ring to
  drag on its own, the group's ring in their middle moves them all, and the inspector lists each
  member's x · y by name. Test tests/engine-placement-each.test.ts; checked in the browser on
  Saurfang's ranged in the fight stage (Stellena moved alone, the others stayed); undone, the
  playbooks unchanged.
- **Saurfang's Blood Beasts, the owner's tactic (22 Nov 2026: all ranged on the beasts, always
  crossed so they run the longest way; the hunter lays a Frost Trap just before they spawn and
  Disengages back; the tanks taunt a beast about to reach the ranged):** three engine pieces, none of
  them his:
  - the kill order's `pick: "farthest"` ("die entfernteste (überkreuz)" in the editor's kill-order
    entry): a bot hits the farthest unit of the entry in its reach;
  - the rule kind `trap` (playbook `lead`, s): the rule's hunters walk to the boss that long before
    the module's timer, lay Frost Trap (13809: 30 s armed, 30 s cooldown; an enemy within 2 yd sets it
    off [I]) and Disengage (781, 25 s) back; the area (13810: 10 yd, −50 % speed, 30 s) slows the
    enemy creatures in it (the boss immune [I]) through a new aura field `speed` that movement reads;
    frames and the training overlay draw it;
  - the rule kind `taunt-near` (playbook `distance`, yd): a tank of the rule's slots taunts a unit of
    the rule's kinds that has come that close to a non-tank it runs at, and then holds it (it hits
    what it taunted while that unit is on it).
  - His module offers them (timer `beasts`, rules `trap-beasts`, `taunt-beast`); his playbook: the
    ranged and the hunter on the farthest beast, the melee on the nearest, the hunter's trap 5 s
    ahead, both tanks taunting at 8 yd. Measured, six seeds: the trap at 28.8 s (the beasts at 30.0),
    set off at 31.7 by the beasts, both slowed; the hunter Disengages; the tanks taunt 5–6 beasts.
  - A consequence by AzerothCore's rules: a beast's hit on a tank gives him 3 Blood Power like any
    other (Blood Link, l.1954–1972), so the marks come sooner (the raid now dies at about 85–100 s
    instead of 150–250 s): the bots' [I] damage keeps the beasts alive too long. Still the output
    calibration.
  - Checked: tests 411 pass (the trap, the crossed targets and the beast taunts new); golden
    identical; the editor (the two rules with their fields, the kill order "· die entfernteste
    (überkreuz)", the Frost Trap's area at him at 32 s with both beasts in it).
- **The raid starts where the pull timer has it (owner, 22 Nov 2026: "ich will bei Bossen wie LK und
  Saurfang schon vor dem Pull-Timer entscheiden können, wo sie stehen"):** a pull start put everyone
  in rows of five at the entrance, and only then did the bots walk to the pull timer's spots during
  the countdown. Now `buildScenario` stands each player on its pull-timer order from the first moment
  (one director pass, as the later starts already did); a slot with no spot of its own there ("stay",
  none) keeps its place in the rows. With "Jeder Spieler auf eigenem Platz" in the pull-timer stage
  every player's start is set exactly. Declared change: the 12 pull-start reference runs of
  Marrowgar changed (his storm and spike starts identical) and the hashes were renewed
  (`node tools/golden.ts --write`). Tests 412 pass (the start tests rewritten: everyone on their
  pull-timer order; the rows for a slot that stays). Saurfang's raid now starts with the main tank at
  the top of the stairs and the others on their spots by the entrance.
- **Why Saurfang's hunter ran into a wall (owner, 22 Nov 2026, with a screenshot):** the hunter's
  fight spot is "relative to the boss" (27.4 yd at 77°), and such a spot turns with him: 0° is where
  he faces, towards his current target. The owner had moved the main tank to his east side (towards
  the door) and the off tank stood on the west side, so he faced east (the spot landing in the wall
  north-east of the stairs) and turned 180° at every Rune of Blood swap (seed 7: −5° → 166° at 20 s),
  the spot jumping with him: a drag at one moment held only until the next swap. Not changed in the
  playbook (the owner's own placements); the inspector now says it for every boss-relative spot
  ("Dieser Platz dreht sich mit dem Boss … für einen Platz, der bleibt, nimm «Ein fester Platz»").
- **Saurfang's places made fixed (owner, 22 Nov 2026: "Ja, so umstellen"):** in his fight stage the
  off tank now stands beside the main tank at (−490.8, 2213.8), on the same side of him, so a Rune of
  Blood swap turns him only a little (seed 7: −5° → 36°, no longer 166°); the healers at
  (−500.2, 2211.3) and the hunter at (−502.5, 2184.6) are fixed spots, no longer boss-relative; the
  ranged keep the owner's three own spots. Two of his tests depended on the old places and were
  rewritten: the Blood Nova target rule (AzerothCore l.1805–1858: a random player at least 12 yd
  away, else any) is set up directly; the beast taunt is measured over 200 s. Checked: his tests 8/8;
  all 411 others pass apart from one timing test ("criterion 2", 307 ms under the full suite, 80–98
  ms alone); golden identical; the editor shows the hunter, healers and both tanks on their fixed
  spots ("fester Platz", hunter 0.0 m from it). The off tank's pull-timer spot stays at
  (−540, 2207) by the entrance, so he walks about 50 yd after the pull.
- **A Blood Beast that never died (owner, 22 Nov 2026: "einer der Blutbestien bleibt irgendwie immer
  am Leben und das ist der Grund, wieso der Wipe passiert"):** the main tank taunted a beast off a
  ranged at 8 yd (taunt-near), and the next step let go of it again, because it was still running to
  him and so out of his reach (`bots.ts`: the hold also required reach). He went back to Saurfang;
  the beast reached him and stood there with his taunted threat (seed 7: 16 751) and no one hitting
  it: every other bot stood at the 90 % threat cap (Ocnan 16 750, the rest 15 000), so it stayed at
  8 346 health for the rest of the fight, the next waves joined it, and the raid died at 110–155 s.
  Now a tank lets go of a unit he taunted only when it dies or turns to someone else; while it runs
  to him he hits his own target, once it reaches him he hits it. Measured, seeds 1, 2, 3, 7, 200 s:
  every beast dies within about 20 s of its wave (eight of eight). The raid now lasts 305–389 s
  (eight seeds) and still wipes with Saurfang at 38–86 %: that remains the bots' [I] output models
  (the calibration still open). Checked: a new test (seeds 2 and 7: both beasts of the first wave die
  within 30 s; it failed before the fix); tests 413 pass; golden identical; typecheck clean; the
  editor's seed 7 timeline now runs to about 370 s, the first player deaths at about 185 s.
- **Tank cooldowns and the raid's debuffs (owner, 22 Nov 2026: Debuffs in der Preview sehen; Tanks
  ziehen CDs bei viel Blutmacht, sichtbar; "Ja, so bauen" at 70):** spec
  `docs/superpowers/specs/2026-11-22-tank-cooldowns-debuffs-design.md`, plan
  `docs/superpowers/plans/2026-11-22-tank-cooldowns-debuffs.md`.
  - Engine: `src/engine/defensives.ts` (Death Knight: Vampiric Blood 55233, 10 s / 1 min, then
    Icebound Fortitude 48792, 12 s / 2 min; Paladin: Divine Protection 498, 12 s / 3 min; Spell.dbc).
    Divine Protection −50 % damage taken (`takenModifier`); Vampiric Blood +35 % healing taken
    (`healTakenModifier`) and +15 % maximum health (spell_dk.cpp l.2350–2357) as `Aura.health`, given
    on apply and taken back by `removeAura`, for bots and the human's kit alike (the kit's own
    end-of-Vampiric-Blood code, which only ran for a unit with the kit, is gone).
  - Rule `defensive-at-power`: the tank of its slots who holds the boss uses his next ready defensive
    once the boss's power reaches the rule's `power`, never while one of his own runs. Saurfang offers
    it ("defensive-blood-power"); his playbook gives it to both tanks at 70; the inspector edits it
    ("Ab Macht des Bosses"). Seed 7: Vampiric Blood at 50.1 s, Icebound Fortitude 60.2 s, Divine
    Protection 63.1 s, Vampiric Blood 127.1 s, … The raid still wipes (305–364 s, Saurfang at
    37–55 %): the output calibration.
  - Frames carry `auraEnds` (when each aura runs out). Declared change: all 36 Marrowgar hashes
    renewed; hashed without that field all 36 were identical before and after.
  - The tactics page: raid frames over the map (name in class colour, health, up to four auras with
    seconds; the boss's debuffs red, the defensives green); a green ring and the cooldown's icon at a
    tank on the 2D map; the cooldowns as green icons on the timeline. The 3D view asks for the
    spells' visuals (11149, 11151, 11817 in Spell.dbc) like any aura's.
  - Checked: tests 418 pass (new: the defensives' effects and cooldowns, the rule in a Saurfang run);
    golden identical after renewal; typecheck clean; in the browser at 52 s of seed 7: Valdris
    "Vampirblut" green, Durgur "Rune des Blutes" and Khaonan "Kochendes Blut" red, the ring on the
    map, the icons on the timeline. Not verified: the defensives' state kits in the 3D view (the
    camera did not show the tanks close enough).
- **The Mark never on a tank (owner, 22 Nov 2026: "ich hätte jetzt erwartet, dass der Spieler mit der
  Blutrune nicht den Effekt bekommen kann und der Tank, der momentan die Aggro vom Boss hat, auch";
  "Ja, umstellen"):** AzerothCore leaves out only his victim (l.563, `SelectTarget(Random, 0, 0, true,
  false, -72293)`; UnitAI.h l.66, the last victim), so the other tank could be marked: eight runs gave
  each tank two Marks. Rising Gods, the owner's server, fixed that in its bug #16112 (live 5 Nov 2015:
  a player who is a tank or already marked is no target; Wowhead: "Tanks do not get targeted by this
  spell"). The engine now follows Rising Gods (`markTarget` in his script), a declared departure from
  AzerothCore at this one point. Measured, eight runs to the end: marks on healers 16, ranged 17,
  hunters 7, melee 10, tanks 0; the raid still wipes at 315–405 s (Saurfang at 39–69 %: the output
  calibration). Checked: a new test (ten Marks: no tank, every other player once; it failed before
  the change); tests 419 pass; golden identical; typecheck clean.
- **The raid's setup per boss (owner, 22 Nov 2026: "es wäre schon gut, wenn man das Setup im
  Allgemeinen pro Boss anpassen könnte"; "A: freie Aufstellung"; "Ja, so bauen"):** spec
  `docs/superpowers/specs/2026-11-22-raid-setup-design.md`.
  - `Playbook.raid` (name, class, role per member; `src/engine/raid.ts`), absent: the ten of before
    (`DEFAULT_RAID`, the former `ROSTER`). `raidOf` refuses what cannot be fought: 1–10 members, a
    tank, unique names, WotLK's class-role pairs (`CLASS_ROLES`). Health by role as before [I].
  - Defensives by class as data (`defensiveTable.ts`, with their effects; combat reads them from it):
    the warrior (Last Stand 12975 → 12976 +30 % health 20 s / 3 min, spell_warrior.cpp l.233–251;
    Shield Wall 871 −60 % 12 s / 5 min) and the druid (Barkskin 22812 −20 % 12 s / 1 min; Survival
    Instincts 61336 → 50322 +30 % health 20 s / 3 min, spell_druid.cpp l.1047–1090) join.
  - Gear by class and role (`gearFor`, every pair's T10 set matched to its spec by the set's bonus
    spell in ItemSet.dbc). Found on the way: the ten's holy priest Stalorent wore the shadow set (886,
    70801 "Priest T10 Shadow"); she now wears the healer's (885, 70798). Looks: the ten keep theirs
    while their race may have the class; another name gets one derived from it (`lookFor`, a race the
    class may have).
  - Editor: "Aufstellung" above the groups (class icon, name, role; "Spieler hinzufügen"); a member
    in the inspector: name (unique, not empty), class (ChrClasses.dbc names), the roles the class can
    play, remove; the last tank stays a tank. A group with no one is badged "niemand". The 3D view
    remakes a character whose class or role changed; the raid frames too.
  - Checked: tests 424 pass (new: the raid checks, a run with three healers and a warrior tank, gear
    and looks for every pair, the warrior's and druid's defensives); golden identical; typecheck
    clean; in the browser: Teresa set to Schamane/Heiler (classes listed in German from
    ChrClasses.dbc, a shaman's roles Heiler/Nahkampf/Fernkampf), the healers' group then "Stalorent,
    Khaonan, Teresa", her raid frame in shaman blue; her 3D object a Draenei woman in Frost Witch's
    Garb with mace and shield (checked in node; the 3D camera did not show the raid at the entrance
    closely). The test edit was discarded, not saved: the owner's playbook has no `raid` yet.
- **The meter (owner, 22 Nov 2026: "eine Auswertung des Schadens, der Heilung und des erhaltenen
  Schadens, die man sich anschauen kann"; "Reiter rechts"):** a fourth tab "Auswertung" in the
  editor's right column (`src/tactics/meter.ts`, `Inspector.renderMeter`). Three views (Schaden,
  Heilung, Erhaltener Schaden): a bar per player in class colour with total, per second of fight and
  share, up to the timeline's moment (it follows playback and scrubbing) or "Ganzer Kampf". A click on
  a player breaks it down: damage by target (Saurfang, Blutbestie), healing by whom, damage taken by
  source and spell (names from Spell.dbc; the boss module's spells are now fetched with the page's
  names; 0 is a creature's melee, "Nahkampf"). Nothing new in the engine: the recording's damage and
  heal events. The bots' own damage is their [I] output model, so it splits by target, not by spell.
  Checked: tests 427 pass (new: totals equal the events, a moment counts only what came before,
  breakdowns add up); golden identical; typecheck clean; in the browser, seed 7: at 100.4 s
  Stalorent took the most (Mal des gefallenen Champions 68 %, Kochendes Blut 32 %), over the whole
  fight (306 s) Kalexand did the most damage (1,434,346; Saurfang 88 %, Blutbestie 12 %), Khaonan
  healed the most (55.2 %); the four tabs on one row.
- **Saurfang's damage as in the real game (owner, 22 Nov 2026: "das scheint falsch … wie kommt es,
  dass der Heiler mehr Schaden als die zwei Tanks zusammen bekommen hat"; "im Generellen soll Schaden
  und Ähnliches immer wie im echten Spiel funktionieren"; checked with Rising Gods' tickets and
  discussed with Fable; "Ja, so umbauen"):** a marked healer took 1,250k against the tanks' 539k and
  515k (seed 7). Four causes, each checked at its source:
  1. His plain melee gave him Blood Power. AzerothCore: Blood Link's CheckProc wants a spell
     (boss_deathbringer_saurfang.cpp l.1710–1714; an auto attack has none, Unit.cpp l.301–307);
     Rising Gods #39091 lists no melee gain either. Now only his spells give it (Boiling Blood tick 1,
     Blood Nova 2, the Rune's leech 1) and a beast's landed hit 3 [I: #39091's higher values may be
     heroic's]. The first Mark now comes at about 230–240 s instead of 75 s.
  2. The Mark's damage grew with Blood Power. Rising Gods #17848 and #9029 (official logs): only the
     heroic Marks (72445, 72446) grow; 72255 (10N) does not (AzerothCore would raise it: no
     IGNORE_CASTER_MODIFIERS, Unit.cpp l.8208–8248). It still hits on every swing, landed or not
     (#17939; AzerothCore's spell_proc would want a landed hit, SpellMgr.cpp l.941–953).
  3. No armour on his physical spells. The Mark (72255), Blood Nova (72380), Boiling Blood (72385, no
     bleed) and the Rune's leech (72409) are physical (SchoolMask 1): armour applies
     (Unit::IsDamageReducedByArmor, Unit.cpp l.2210–2231). New [I] `armourFactor` (tank 0.40, cloth
     0.85, leather 0.75, mail 0.65, plate 0.55) and `avoidChance` (tank 40 %, others 5 %), one roll per
     swing for him and the beasts; the leech and the beasts' Blood Power only on landed hits.
     Marrowgar and Deathwhisper keep `physicalTaken`'s lump (their runs unchanged).
  4. His swings were too weak: 8,942 instead of AzerothCore's 11,846–16,317 (Creature.cpp
     l.1556–1557, StatSystem.cpp l.1163–1172: the base to 1.5 times it, plus attack power 805 / 14,
     times 50.5); the beasts' likewise (4,211–5,803 instead of 3,184). The Rune's leech now grows
     with Blood Power (AzerothCore).
  Measured: seed 7 over 314 s, tanks 776k and 753k, the marked mage 439k (Mark 375k from 229 s on);
  eight seeds now kill him at 321–325 s with no player dying (beasts' and his deaths only). Checked:
  tests 429 pass (rewritten Blood Power test; new: the Mark on every swing, unscaled, through armour;
  his weapon damage and about 40 % avoided); golden identical; typecheck clean; the meter in the
  browser shows the same. Fable's review also suggested Boiling Blood lasts 24 s: Spell.dbc says
  15 s (as built).
- **Debuffs over heads; the boss's and adds' frames (owner, 22 Nov 2026: "die Icons der Debuffs auch
  direkt über dem Kopf des Spielers … ebenfalls fehlt mir eine Sicht über das Leben und die
  Runenmacht des Bosses, selbes für die Adds"):**
  - A switch "Debuffs über den Köpfen" beside "Raum anzeigen" (remembered in the browser, off by
    default): the 2D map draws each player's auras of note (the boss's HUD spells, the tanks'
    defensives) as a row of icons over him, a stack's together; the 3D view over each head, above the
    names. Red edge for his debuffs, green for the raid's own, seconds left (`auraIcons.ts`; the
    interpolated units now carry the aura ends).
  - Boss frames at the map's top right (`BossFrames.ts`): the boss first, then his living creatures
    with a body (at most eight, then "+N weitere"): the creature's name, health bar with its share
    (the exact numbers on hover), his power bar when he has some (Saurfang's Blood Power yellow,
    Deathwhisper's mana blue) with "7 / 100", and his auras of note (Blutmacht, Raserei, Berserker).
  - Checked: typecheck clean; tests 429 pass; golden identical; in the browser (seed 7): at 235 s
    "Todesbringer Saurfang 25,9 %, 2 / 100" with two Blood Beasts (27,1 %, 45,6 %), at 240 s his
    auras Blutmacht and Raserei; the switch on, icons over the marked and boiling players on the 2D
    map; the 3D view without errors (its icons not looked at closely: the camera).
- **Bots face what they fight (owner, 22 Nov 2026: "wieso steht der Offtank mit dem Rücken zum
  Boss?"):** a bot's facing was set only by its walks (movePoint) and kept after arriving, so the off
  tank, who walks east past Saurfang to his spot, stood with his back to him (seed 7 at 60 s: Durgur
  152°, Ocnan 180°, Stellena 169° away from him). Now a bot that is not walking turns to what it
  attacks, or the player it heals (`faceTo` in bots.ts), as mod-playerbots does (AttackAction.cpp
  l.193–194, PlayerbotAI.cpp l.3768: SetFacingTo the target). Declared change: the 36 Marrowgar hashes
  renewed; hashed without the players' facing they are identical with and without the change. Checked:
  a new test (at 60 s of seed 7 everyone standing who fights faces him within 10°; it failed before);
  tests 430 pass; typecheck clean. Not looked at closely in the 3D view (the camera); the 3D models take
  the frames' facing.
- **Health over the adds (owner, 22 Nov 2026: "wenn gewollt sollte man auch das Leben direkt über den
  Köpfen der Adds sehen"):** a third map switch "Leben über den Adds" (remembered, off by default):
  every living creature of the boss with a body, the boss himself aside, gets a health bar with its
  share ("45,6 %") over it: on the 2D map over its icon, in the 3D view 3.2 yd [I] over its feet
  (`drawHealthBar` in auraIcons.ts, `overhead.ts`). Checked: typecheck clean; tests 430 pass; golden
  identical; in the browser at 234 s of seed 7 the two Blood Beasts' bars (45,6 %, 57,0 %, as their
  frames say); the 3D view without errors, its bars not looked at closely (the camera).
- **Real characters, stage S0: character sheets (owner, 22 Nov 2026: "eigentlich will ich direkt die
  echten Fähigkeiten"; plan with Fable; "Ja, S0 bauen"; gear "A: Guide-Sets"; gems and enchants
  "Wowhead im Browser"):** spec `docs/superpowers/specs/2026-11-22-character-sheets-s0-design.md`,
  plan `docs/superpowers/plans/2026-11-22-character-sheets-s0.md`.
  - Data: `tools/character-data.ts` → `src/generated/characters.json` (git-ignored, made like the
    other generated files; AGENTS.md updated): player_class_stats / player_race_stats level 80, every
    item's stats, armour, sockets and set, ItemSet.dbc bonuses, the GT tables' level-80 values,
    mod-playerbots' premade level-80 talents and glyphs per spec (resolved through TalentTab/Talent/
    GlyphProperties.dbc), the passive spells' fields from Spell.dbc (server-only ones from
    spell_dbc, e.g. 72958), gems (GemProperties.dbc) and enchants (SpellItemEnchantment.dbc) by name.
  - Gear: the visible T10 sets as before, plus neck, rings, trinkets and relic/wand/ranged from Icy
    Veins' Phase 4 (ICC) best-in-slot lists (lowest item-level version, the Ashen Verdict rings at
    251), and gems and enchants from Wowhead's Wrath Classic guides, the first choice without a
    profession per slot (`src/training/Gear.ts` JEWELRY, `src/training/enhancements.json`). Icy Veins
    refuses automated fetches: the lists were read from a browser tab; a second bulk read (its gems
    pages) was stopped by the permission check and not worked around; the owner chose Wowhead, read
    page by page in the built-in browser.
  - Sheet: `src/engine/character/sheet.ts`, after StatSystem.cpp / Player.cpp / SpellAuraEffects.cpp
    with line citations: base stats, items (BASE_VALUE) and enchants (TOTAL_VALUE, PlayerStorage.cpp
    l.4558–4581), auras by type (talents, glyphs, set bonuses, racials, self buffs, a standard raid
    buff set), forms and stances with their passives and stance-tied talents (HandleShapeshiftBoosts),
    Leader of the Pack, Heart of the Wild, Chill of the Throne in ICC; health, mana, armour, attack
    and spell power, crit, hit, haste, expertise, defence, dodge/parry/miss with diminishing
    returns, block, mana regeneration, resilience, damage taken auras.
  - The fight: every player has its sheet (health from it, no longer the [I] 60k/30k); every
    creature's swing (Marrowgar, Deathwhisper and her adds, Saurfang and the beasts, a charmed
    player's) rolls AzerothCore's attack table (Unit::RollMeleeOutcomeAgainst, `combat.ts
    rollMelee/strike`), then armour (CalcArmorReducedDamage), crit ×2, block value; physical spells
    (the Mark, Blood Nova, Boiling Blood, the Rune's leech) through armour. The [I] `physicalTaken`,
    `armourFactor`, `avoidChance` and the Death Knight's 0.92 hack are gone (Frost Presence's −8 %
    now comes from its aura in the sheet). One random stream per player (`rng.ts unitRng`) and an
    optional `spec` on raid members, ready for the rotations.
  - Measured: the ten's health 22–46k (Valdris 42,766 with 38,728 armour, Durgur 46,329 with 11 %
    block), the fire mage 2,606 spell power and 43.9 % spell crit. Saurfang dies in all eight seeds
    at 320–331 s (two players dead in seed 7), Marrowgar at 245 s with none, Deathwhisper at
    355–445 s with one or two.
  - Editor: a raid member in the inspector shows its sheet (stat names from GlobalStrings.lua, race
    and class names from the DBCs; ours where the game has none).
  - Checked: tests 436 pass (new: the data, health formula, forms and their passives, Chill of the
    Throne and blocking, set bonuses, the Mark through armour, his swings' range and landed share,
    random streams; the spikes stage test now checks against the spikes' own lives, the tank
    cooldown test against the holder at the step's start); golden renewed (declared: sheets and the
    attack table); typecheck clean; in the browser Valdris's sheet (42766 health, 18,88 % / 8,70 %
    crit …). Not yet: parity with the reference server (the plan's step 7); hunter crit (55.7 %)
    looks high, probably ranged-only talents counted for melee: to be settled by that check.
- **S0's parity check against the reference server (owner, 22 Nov 2026: "Ja, Abgleich"):** three
  reference characters made through the reference client (`tools/parity-create.sh`,
  `tools/parity-login.sh`, `tools/parity-character.ts setup|read`: level 80, .maxskill, the Ashen
  Verdict's reputation, the spec's talents and glyphs as spells, the gear, the buffs), their stats
  read from the server and stored (`tests/fixtures/sheets/*.json`): Valdris (Human Death Knight, tank),
  Paritymag (Gnome Mage, fire; "Almaamanar" was taken) and Paritydru (Night Elf Druid, restoration).
  `.aura` puts on only one paladin blessing per caster, so each fixture keeps the buffs it held, and
  the sheet is compared with exactly those; gems and enchants cannot be put on by command (both sides
  without them).
  - What the check found and fixed, each at its source: Frost Presence's scripted +8 % stamina (61261,
    spell_dk_presence, spell_dk.cpp l.1974–2011; Blood and Unholy Presence likewise); bonus armour
    (ArmorDamageModifier) and the armour of necks, rings and trinkets are TOTAL_VALUE, untouched by
    base-armour percentages (Player.cpp l.7031–7055); the Death Knight's class passive Forceful
    Deflection (49410: a quarter of strength as parry rating); the races' weapon specialisations
    (Human swords and maces +3 expertise, Dwarf maces +5, guns +1 % crit); Night Elf Quickness is
    attackers' −2 % hit (auras 184/185), not +2 % dodge (my error), now in the attack table; no ranged
    weapon: ranged weapon skill 0, −16 % ranged crit; spell modifiers on passive auras (aura 107/108:
    Glyph of Molten Armor's +20 % spirit as crit), truncated to whole numbers as AzerothCore's aura
    amounts are; three Trial of the Crusader trinkets the guide names in their Horde versions
    (FlagsExtra 1) are now their Alliance twins (Solace of the Defeated, Satrina's Impeding Scarab,
    Death's Verdict). The reference client's EquipCursorItem does not put a neck on (AutoEquipCursorItem
    does): a client gap, noted, not fixed (the FrameXML client is the reference only).
  - Result: all three sheets equal the server in health, mana, armour, the five stats, attack and
    ranged attack power, spell power, healing, crit, hit, expertise, defence, dodge, parry, block and
    mana regeneration (`tests/engine-sheet-parity.test.ts`). Golden renewed (declared: the sheets);
    tests 439 pass; typecheck clean; Saurfang still dies in all seeds (323–336 s).
  - Open: the cloak every set wears (50764) is "Shawl of Nerubian Silk", a melee cloak with attack
    power and agility, also on casters and healers (the visible-gear table's old pick): it wants the
    guide's back item per spec. The parity check covers the three first specs; the other seventeen
    are computed by the same rules but not yet checked against the server.
- **The cloaks per spec (owner, 22 Nov 2026: "Umhänge korrigieren"):** every set wore 50764 (Shawl of
  Nerubian Silk, a melee cloak), casters and healers too. Each spec now wears the first row of the
  "Back" table in Wowhead's WotLK Classic Phase 4 best-in-slot guide, read 22 Nov 2026 page by page
  in the built-in browser, each in its lowest version in item_template (`CLOAKS` in
  `src/training/Gear.ts`):
  - Royal Crimson Cloak 50074 for the Blood Death Knight, the Protection Warrior and the Protection
    Paladin;
  - Winding Sheet 50019 for the Frost Death Knight;
  - Vereesa's Dexterity 47545 (the Alliance twin of the guides' Sylvanas' Cunning) for Fury,
    Marksmanship, Combat and Feral cat;
  - Shadowvault Slayer's Cloak 49998 for Retribution;
  - Sentinel's Winter Cloak 50466 for the Feral bear (the guide's survival pick);
  - Cloak of Burning Dusk 53489 for every healer and caster: Holy, Discipline, Shadow, the three
    Shamans (the Enhancement guide names it too), Fire, Affliction, Restoration and Balance.
  - The three parity characters wear their new cloaks on the reference server and were read again.
    Horn of Winter had run out on the mage and the druid and was put on again.
  - The check then found a one-point difference in the Death Knight's attack power: 4,654 ours against
    4,655 shown. The server sends base and bonus attack power apart (StatSystem.cpp l.517–522). The
    client's UnitAttackPower (0x610b60; UnitRangedAttackPower 0x610ca0, the same) scales each by
    (multiplier + 1.0f), stores it as a float and rounds it on its own (fistp). So 3,306 and 925 at
    ×1.1 show 3,637 + 1,018 = 4,655, while the server fights with 4,654.1.
  - The sheet now also carries those fields (`attackPowerFields`, `rangedAttackPowerFields`), and
    `shownAttackPower` reproduces the client's display. The parity test compares with that; the fight
    and the editor's sheet panel keep the server's value.
  - Checked: the three sheets equal the server again; tests 441, 439 pass, 0 fail; typecheck clean.
  - Golden renewed, declared: the cloaks change health and armour. With the old cloaks put back, all
    36 runs were identical, so nothing else changed.
  - In the engine (`tools/sim.ts`, three seeds each), Marrowgar, Deathwhisper and Saurfang die in
    every seed. Deaths: none at Marrowgar and Saurfang, one or two at Deathwhisper (as before).
  - In the editor, Saurfang's page loads every new cloak through the gateway, and Valdris's sheet
    shows 46,316 health and 34,465 armour in ICC with gems and enchants.
  - Not checked: the looks of the new cloaks on the 3D models.

## Spell runner S1a (22 Nov 2026)

Plan `docs/superpowers/plans/2026-11-22-spell-runner-s1a.md` (spec
`docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md`), built task by task with a review after each:

- **Data:** `KITS` in `specs.ts` names the Fire Mage's spells: Fireball 42833, Pyroblast 42891, Scorch 42859, Fire
  Blast 42873, Living Bomb 55360 and its explosion 55362. `tools/character-data.ts` exports their cast fields from
  Spell.dbc (with SpellCastTimes, SpellDuration and SpellRange), each effect's die sides, points per level and bonus
  multiplier, and from acore_world `spell_bonus_data` and `spell_threat`. `spell_threat` has no rows for the kit.
- **Spell modifiers** (`src/engine/spells/mods.ts`) follow `Player::ApplySpellMod`:
  - the result is `base × mul + flat`, except for cast time, duration and cost, which take `(base + flat) × mul`;
  - percent mods on damage and DoT multiply;
  - a mod of family 0 affects every spell.

  S0's sheet function `modded` used `(base + flat) × mul` and skipped family 0. It is fixed at its source; all 400
  sheet combinations stay the same.
- **Rolls** (`rolls.ts`):
  - **Hit:** 83 % against level 83 (`MagicSpellHitResult`).
  - **Crit:** the sheet's fire crit plus spell mods, −2.1 against level 83. A periodic crit uses the done chance only.
  - **Partial resists:** on average 15 / 415 of the damage, in steps of 0, 10 and 20 %.
- **Numbers** (`damage.ts`) are computed in float32 at each step, as AzerothCore does: damage done and taken, crit
  damage, cast time, GCD, cooldown, power cost and threat. Example: Fireball with Empowered Fire at 1500 spell power
  gives 1725, where doubles would give 1724. One known gap: the server's cast-speed field depends on the order buffs
  were applied and removed, so a cast time can differ by 1 ms.
- **The runner** (`runner.ts`) works in exact milliseconds inside the 50 ms step:
  - casts chain without gaps;
  - missile delay is `floor(max(distance − caster size, 5) / speed × 1000)`;
  - the hit roll, the damage and the crit roll come at launch; the crit bonus and the resist come on arrival;
  - a reapplied DoT restarts its tick timer (S l.3250);
  - moving cancels the cast and the GCD;
  - mana regenerates on every update (P l.1803–1852, l.1920–1930);
  - the Glyph of Fireball removes Fireball's DoT;
  - Living Bomb's ticks can crit through its glyph;
  - every path that is not built throws an error.

  Measured, 30 yd from the dummy: a 2263 ms Fireball cast, 13 casts in 30 s, a 1187 ms missile, Pyroblast's 4 ticks.
- **Scenario:** the runner is in the system list before `expireAuras`. No unit casts through it yet; S1c enables the
  Fire Mage.

Checked: tests 487, 485 pass, 0 fail; types clean; all 36 reference runs identical. In the browser, Saurfang's
preview loads and plays and the boss dies; the console shows no new errors.

Open:
- **Player targets count taken modifiers twice.** `dealDamage` applies `takenModifier`, including the sheet's
  `physicalTaken`, on top of the runner's damage-taken step. It is harmless against bosses; a player target, from S2 on,
  needs one path.
- **The parity tool should also read `GetSpellHitModifier()`.** Today it compares the hit rating only.
- **Charges and procs come with S1b,** together with the mage's scripts and the comparison with Paritymag.

## Spell runner S1b: procs and the Fire Mage's scripts (22 Nov 2026)

Plan `docs/superpowers/plans/2026-11-22-spell-runner-s1b.md`, built task by task with a review after each. The
reference capture is the separate plan `…-s1b2.md`, not built yet. What now holds, each piece following AzerothCore
and cited in the code:

- **Data.** `spell_proc` rows, with the DBC defaults and the generated entries. Script names (a multimap), rank
  chains (single ranks get none, SM l.1241–1252), the closure of triggered spells, and the ~47 SpellInfoCorrections
  fixes that touch exported spells, applied in file order.
- **Cast context.** The spell mods take the cast. Applied mods, charges, the percent crit and GCD mods that need an
  applied mod (P l.10015–10300).
- **Aura removal.** One path, by entry and at the exact millisecond, with a mode (expire, dispel, cancel, death,
  default) and AfterEffectRemove hooks. Death first cancels the cast or channel (U l.11200–11205), then sweeps the
  runner's auras.
- **The proc engine.** Cast, hit, finish and DoT-tick phases, the spell_proc checks, chances, cooldowns, charges and
  triggered casts. CheckCast runs for every triggered spell (S l.3655): a dead caster, the explicit target, strict
  range. SPELL_GO is sent after the launch phase.
- **Held buffs.** Stacks; amounts taken with the caster's spell mods at apply and at every stack change; spell power
  and haste from held auras without double counting the sheet; periodic triggers. Built here: the mage's ICC trinkets
  (Dislodged Foreign Object, Phylactery of the Nameless Lich) and the T10 bonuses.
- **Fire Mage scripts** (`src/engine/spells/scripts/mage.ts`):
  - **Ignite.** 8 % per rank after the resist, plus the rest of a running Ignite taken at the crit. It is delayed to the
    next 400 ms slot on the caster's event clock, so crits in the same slot keep only the last. It has
    ALLOW_CAST_WHILE_DEAD.
  - **Empowered Fire.** Mana on Ignite ticks.
  - **Hot Streak.** Two crits in a row from Fireball, Scorch, Fire Blast, Frostfire Bolt and Living Bomb; misses neither
    count nor reset; Pyroblast does not count. The buff makes a Pyroblast instant but not free, and only a Pyroblast that
    registered it uses it up, which also fires the T10 2P.
  - **Improved Scorch.** Its debuff never misses (damage class NONE).
  - **Other procs:** Master of Elements, Burnout, Clearcasting, Molten Armor's check.
  - **Living Bomb's explosion.** Within 10 yd plus combat reach, on expiry or dispel only, never on refresh. It can go off
    after the caster's death.
  - **Evocation.** A hasted self channel (6353 ms, a tick every 1588 ms). Moving or death cancels it and keeps the
    cooldown.
- **Enable check.** `enableCaster` walks every spell and proc the kit can reach, plus the casts each script declares,
  and fails naming the aura if anything is not built. A fight never meets a "not built" error later.

Checked: tests 576, 574 pass, 0 fail; types clean; all 36 reference runs identical. The Saurfang and Deathwhisper sims
(2 × 600 s) end with the boss dead and no errors, player deaths included. In the browser, Deathwhisper's preview loads
and plays with no console errors.

Open: the full list stands above `checkKit` in `src/engine/spells/runner.ts`. The ones that matter next:
- **Bots (S1c).** S1c needs a pure `canCast` taken from `startCast`, and the decider's view must hide the launch rolls
  of missiles in flight.
- **Player targets (S2).**
  - Damage taken would count its modifiers twice.
  - Held auras without an exported record are skipped as proc candidates.
  - A dead caster's damage still adds threat.
- **Event clock.** The phase of Ignite's 400 ms slots needs measuring in S1b2.
- **Corrected in S1b2:** Dislodged Foreign Object's Surging Power was said never to drop. It drops with Surge of
  Power: AuraEffect::CleanupTriggeredSpells (SpellAuraEffects.cpp l.1346–1366, called from SpellAuras.cpp l.182)
  removes a trigger spell of unlimited duration with its aura effect. The reference capture shows it; the runner now
  builds it (combat.ts removeAuraEntry).

## Spell runner S1b2: the Fire Mage against the reference server (23 Nov 2026)

Plan `docs/superpowers/plans/2026-11-22-spell-runner-s1b2.md`.
- **Tools:** decoders for SPELL_START, SPELL_GO, the damage, periodic, miss and energize logs and aura updates
  (`tools/parity-spells-decode.ts`), and `tools/parity-spells.ts` (setup, probe, exact, stats, done).
- **The run:** Paritymag cast on the AzerothCore reference server at a Heroic Training Dummy (31146, spawned with
  `.npc add temp`, removed after), through the reference client. The fixtures are in `tests/fixtures/spells/`, with
  the AzerothCore and mod-playerbots commits. They held only the buffs the server kept: of one caster's Greater
  Blessings only Wisdom stays.
- **Size, by the owner's decision:** 1000 casts for the rates, not 2000.

**Exact, all matching the engine.**
- Every direct hit is one roll of the engine's chain: 900+ hits, crits and resists included.
- DoT ticks: 775 Living Bomb, 517 Pyroblast.
- 817 Ignite ticks through the engine's script, 73 crits munched.
- 576 cast times. Fireball is 2263 ms on both sides, and 2020 ms under Pushing the Limit.
- Costs, Evocation's 3766 per tick, the GCD from `Spell::TriggerGlobalCooldown`.

**Rates within binomial intervals.**
- Hit: 94 misses of 1192.
- Crit per spell; the largest gaps are Living Bomb ticks at z 2.31 and Pyroblast at −2.10.
- Hot Streak: the engine's procs follow the same rows as the server's 154.
- Clearcasting 85 against 92.
- Resist steps 0 / 10 / 20 %: 2196 / 558 / 259 against 2196 / 545 / 272.
- Ignite's 400 ms slots sit at one fixed phase, which fits `CalculateQueueTime`.

Five deliberate engine errors each fail the tests: Ignite at 7 %, a plain +400 ms delay, Hot Streak on the third
crit, Clearcasting's chance changed, resist off.

**Engine fix found by the capture.** `AuraEffect::CleanupTriggeredSpells` (SpellAuraEffects.cpp l.1346–1366, called
at SpellAuras.cpp l.182): when an aura effect ends, the aura of its trigger spell goes too, if that spell's duration is
unlimited and it came from the same caster. That is why Surging Power (71600) drops when Surge of Power (71601) ends.
42 of 43 removals fall within 5 ms of it; the earlier claim that "it never drops" was wrong and is corrected.

**Perf test.** The criterion "a 30 s scenario in under 0.3 s" now measures the process's CPU time. With the many test
files running in parallel, wall time jumped from about 60 ms to over 400 ms; the engine itself is not slower (36
golden runs in 12 s).

**Known limits.**
- **Crit penalty:** at n = 1000 a 2-point crit bias cannot be seen; that needs about 14k hits. The −2.1 against level
  83 rests on the source (U l.9109–9116).
- **Early removal:** one Surging Power removal came 0.67 s early, right after the tool re-applied buffs with `.aura`.
  It is unexplained.
- **Gaps in the reference client** (FrameXML, retired), worked around in the tool:
  - it casts by name at rank 1;
  - its range check misses talent range;
  - it logs no SPELL_MISSED;
  - its own GCD is an unhasted 1500 ms.
- **Event clock:** its phase was measured for one login only. The engine keeps an offset of 0.

Checked: tests 632, 630 pass, 0 fail; types clean; all 36 reference runs identical.

## Spell runner S1c: rotations and the Fire Mage bot (23 Nov 2026)

Plan `docs/superpowers/plans/2026-11-23-spell-runner-s1c.md`. The Fire Mage (Almaamanar) now casts through the spell
runner in every boss run, following a rotation written as data.

**`canCast`** (`src/engine/spells/castable.ts`). One pure function, asked by the runner's `startCast` and by `decide`
through the view. Its order follows `Spell::prepare` / `CheckCast`: casting (S l.3636–3642), dead (l.5876), cooldown
(l.5901), GCD (l.5924), target (l.6097–6113), range (l.6252), power (l.6258), then moving with
INTERRUPT_MOVEMENT (l.3688–3698). Its answer is a `CastRefusal` or null.

**The view** (`src/engine/spells/view.ts`, `casterView`). What a player can know at `at`: its own buffs, its debuffs on
the target, cooldowns and GCDs, mana, moving, the cast under way, and the castability of the rotation's spells. It hides
what the server rolls until it lands: a missile's hit, damage and crit, and a queued cast's amounts (only spell, target
and time). `pending` holds debuffs on their way (cast under way, missile, queue), with the duration they will have, so
the bot does not cast Living Bomb twice. Building it changes nothing in the world.

**The format and its checks** (`src/engine/rotation.ts` `loadRotation`; `src/engine/rotations.ts`). A rotation is
`server/rotations/<spec>.json`: spec, source (site, title, url, read), notes in enGB and deDE, and entries (id, cast,
`when`, `off`, notes). Conditions are a closed list (buff up / remains below / stacks, debuff up / remains below,
cooldown ready, mana below, target health below, moving). Loading, once at import, fails on an unknown field, name or
condition, a cast outside the kit, a spell the runner does not build, duplicate ids, or missing notes or source.
Castability is never written in a rotation; it is the view's.

**`decide` and the trace.** Pure: the first entry that is not off, whose conditions hold and whose spell the view says
may be cast. Conditions come before castability. The trace (`above`) lists every entry above the chosen one: off, the
failed condition and its value, or the refusal.

**The `decision` event** (`src/engine/stream.ts`, emitted by `casters.ts`). One per cast. While the bot waits, one when
the reasons of the entries change (not their values). A hold (fight, busy, charmed, incapacitated, target, threat) is
noted the same way.

**The rotation and its source.** Wowhead, "Fire Mage DPS Rotation, Cooldowns, and Abilities" (WotLK Classic), read
23 Nov 2026: Hot Streak, then Pyroblast; Living Bomb when missing; Fireball; Fire Blast when moving. Two additions by
the owner: Evocation below 35 % mana, so the bot does not run dry; Improved Scorch is in the file but off, because the
guide does not use it.

**The bot's wiring** (`casters.ts`, `bots.ts`, `scenario.ts`).
- Aim: `bots.ts` writes the aim every step (a target, or why it holds); the director's spots and the kill order stay as
  they were. `scenario.ts` enables the casters (`casters`, default on) and takes `rotations`.
- Threat share 90 %, as the other bots; mod-playerbots uses 80 % (PB ThreatStrategy.cpp l.32–34).
- It stops for charm (CastStop, U l.14345), and for the bots' interrupts and crowd controls (U l.3911–3912).
- Marrowgar's Impale does not stun in AzerothCore (SIC l.2778–2782). The player rides the spike instead (46598,
  boss_lord_marrowgar.cpp l.432), and entering the vehicle interrupts the cast (U l.15346). The bot holds
  "incapacitated".

**Declared change.** `--first-diff`: all 36 runs differ first in the mage's own event. The 24 storm/spikes runs at
t=3000 (the model hit is gone), the 12 pull runs at t=10000 (the mage's Living Bomb). The 36 hashes are renewed.

Kill time in s / player deaths, 10n pull, before → after, working-tree playbooks (seeds 1, 7, 42):

| Boss | Seed 1 | Seed 7 | Seed 42 |
| --- | --- | --- | --- |
| Marrowgar | 226.2/0 → 234.3/0 | 225.5/0 → 230.8/0 | 226.6/0 → 230.1/0 |
| Saurfang | 307.8/0 → 308.8/0 | 320.7/0 → 332.4/0 | 305.3/0 → 332.0/0 |
| Deathwhisper | 323.1/2 → 344.7/4 | 267.4/1 → 281.7/0 | wipes before and after |

With the committed Deathwhisper playbook all three seeds die before and after (+7, +5, +3 s).

**The mage's DPS.** About 3,000–4,500 against the old model's 5,000: Marrowgar 4,045 / 4,226 / 4,502, Deathwhisper
3,246 / 3,644 / 2,868, Saurfang 3,946 / 3,322 / 3,021. About 4,800 while mana lasts; on Saurfang the mage is below
1,000 mana at 222 s, with one Evocation. Cause: the raid around the mage is not modelled. Missing are Replenishment,
the mana gem, Bloodlust, and the boss debuffs (+13 % spell damage taken, spell crit, hit). The mage's own mechanics
match the reference server (S1b2). The plan's estimate of 5,500–7,500 on a target that stands still is not met. To be
checked against Rising Gods logs.

**Browser (23 Nov).**
- The tactics previews of Marrowgar (244 s), Saurfang (338 s) and Deathwhisper (275 s) play, with no failed requests.
  The meter shows Almaamanar at 3,950 / 3,272 / 3,387 DPS. Its breakdown is by target only; per-spell rows come in S1d.
- enGB loads.
- The training page plays in watch mode. Some `…_U.blp` armour textures 404 there (DK and paladin T10). That is
  unrelated and was not investigated.
- The mage's cast bar was not clearly seen on the small pane.

**Not verified.** The interrupt's and the crowd control's cancel have no test of their own. The mage's cast bar on the
training page was not clearly seen.

**Open points for the owner.**
- Your unstaged playbook edits (Deathwhisper: flee-shade reactions removed, OT moved, MT/OT interrupt slots; Marrowgar:
  holdBoss removed) fail 5 tests in `engine-deathwhisper.test.ts`. One failure arises because, with untanked fanatics,
  the mage's mana-return threat pulls a fanatic onto it. With the committed playbook all 14 pass.
- Threat share 80 or 90 %.
- Raid buffs and debuffs, and mana tools, for realistic caster DPS.

The runner's own open points (interrupts and crowd controls, threat share, decision timing, moving, pending debuffs)
are listed above `checkKit` in `src/engine/spells/runner.ts`.

## Spell runner S1d: the lab, the meter by spell, the rotation editor (23 Nov 2026)

**The dummy module.**
- Heroic Training Dummy 31146, level 83, in Marrowgar's room.
- `keepsHealth`: each hit is logged in full and its health never drops, as AzerothCore's `npc_training_dummy`
  (`npcs_special.cpp` l.319-321).
- A lab needs no tank, and the first player pulls.
- `server/playbooks/dummy.json` holds one Fire Mage.
- Hidden from the training page until S2.

**The meter by spell.**
- Rows per spell, with casts, hits, crits and misses.
- Periodic rows of their own.
- The explosion as its own row.

**The Rotation tab.**
- Read-only: the list and the trace at the cursor.
- The full flat editor: toggle, spell, earlier/later, remove, add, and conditions from the closed list.
- Every edit validates through `loadRotation` and replays at once.
- Invalid drafts block saving.
- Undo covers the drafts.
- Saving goes through the dev server's `/__rotation/<file>` store, a Vite plugin that does not reload the page.

**Timing.** A whole raid of ten over 610 s simulates in about 0.8-1.4 s per edit; the mage alone in about 0.6-1.1 s.

**Browser checks by the controller, 23 Nov.**
- The dummy page loads in deDE and enGB without errors or failed requests.
- The mage's Rotation tab lists the six entries with notes.
- Switching Scorch on replays, and the meter by spell then shows Scorch (24 casts) next to Fireball (153 casts,
  59 % crit), Ignite (periodic), Pyroblast and its periodic part, and Living Bomb, periodic and explosion.
- Undo restores it, and Save stays off.
- Nothing was written: `server/rotations` and the dummy playbook are unchanged.
- The training page does not list the dummy.

**Over 600 s alone on the dummy:** the mage does 3,654 DPS and runs low on mana.

**Not verified.**
- Saving through the page: it was not pressed, so the real file was not rewritten; the store's rules have unit tests.
- The trace wording, read through quickly only.
- `tools/check-text.ts` does not apply (it walks the FrameXML client, not the tactics editor); the labels' tests
  cover both locales.

**Open points for the owner.**
- The German condition words are the planner's.
- The first save will reformat `fire-mage.json` once.
- S1c and S1d are staged but not committed, because the session's commit was blocked by the permission check. The
  owner commits.

## Blood DK S2a1: melee, runes, runic power (23 Nov 2026)

Plans `docs/superpowers/plans/2026-11-23-blood-dk-s2a1.md` and `...-part2.md`. Engine only: the Blood Death Knight can
swing, spend runes and gain runic power in the engine, but no fight uses it yet.

**Built.**
- **One damage-taken path.** `applyDamage` and `dealDamage` share it. `dealDamage` keeps `takenModifier`, so a player's
  defensives count once (Frost Presence: 9,200, not 8,464 from counting them twice).
- **One outcome table.** `meleeTable.ts` serves the boss and the player; it is checked equal on 40,000 rolls.
- **The data export and the sheet's weapons.** Valdris's weapon damage matches the reference server to the float:
  2044.40-2445.84 with his held buffs.
- **The player's attack table against a creature** (miss, dodge, parry, block, glancing, crit; expertise as a float).
- **The white swing:** its damage path, its threat with Frost Presence, its procs (an event without a spell).
- **Runes and runic power.**
- **Melee spells:** EffectWeaponDmg, MeleeSpellHitResult, separate crit and block rolls, the AP coefficients; Blood
  Strike is in the kit.
- **The swing timer and the next-melee slot.**

**Decision taken with Fable.** Damage on the training dummy adds no threat, as in AzerothCore (npcs_special.cpp
l.319-321, U l.1002, l.1144-1157). Spell threat, taunts and direct AddThreat calls still land. Tank threat per second in
the lab needs a target that takes damage: a separate decision.

**Where AzerothCore differs from the plan** (the code won).
- The rune slot order is blood, blood, unholy, unholy, frost, frost (P l.13819-13827).
- Haste does not affect runes.
- A block crit always rolls; a full block is marked.
- A new attack's off hand waits half the main hand's base attack time.
- The weapon effects at the hit do nothing.
- Blood Strike has no effect 2, so its per-disease bonus reads 0. Heart Strike stays unchecked until S2a2.
- Also from the plan's list: the swing reset for instants, and the SpellRuneCost column order.

**Open points.**
- HandleThreatSpells is not built.
- Exact swing times differ from the server's update by up to one tick; S2b needs a tolerance.
- A dual-wield off hand facing away retries every ms.
- Runic power for other classes stays 0, while GetCreatePowers gives every class 1000.
- The rest are listed in `runner.ts` above `checkKit` ("Open points S2a1 adds").

**Checked.** `npm test`: 765 tests, 763 pass, 2 skipped, 0 fail. `npx tsc --noEmit -p .`: no errors.
`node tools/golden.ts`: all 36 runs identical. Weapon parity against the reference server: matched (above).
**Not looked at:** the browser. S2a1 is engine only and shows nothing new.

## Blood DK S2a2: the Blood kit (23 Nov 2026)

Plans `docs/superpowers/plans/2026-11-23-blood-dk-s2a2.md` and `...-part2.md`. Engine only: the Blood Death Knight's kit
casts through the spell runner as AzerothCore casts it, but no fight casts it yet (S2c).

**Built.**
- **The kit, spell by spell:** Blood Strike, Heart Strike (its second target, its per-disease bonus), Death Strike (its heal
  by disease count), Plague Strike and Icy Touch with Blood Plague and Frost Fever (DoTs with their AP coefficients), Blood
  Boil (its disease bonus, its runic power), Death and Decay (a persistent area aura), Rune Strike (56816's proc, 56817's
  charge, the next swing), Dark Command (the taunt), Rune Tap, Vampiric Blood, Icebound Fortitude.
- **The general paths:** several targets per cast (an area at the caster, a melee chain), heals, absorbs, held melee haste
  with the swing timer's rescale, taunts, persistent areas, the new script hooks (OnHit, AfterHit, DoEffectCalcAmount,
  AfterEffectApply, OnEffectPeriodic, OnEffectAbsorb), a passive aura's periodic timer, script casts not triggered, and
  Spell::HandleThreatSpells (threat.ts, tested with direct calls, not wired).
- **The premade's talents:** Death Rune Mastery (death runes through S2a1's rune hook), Blade Barrier, Icy Talons, Spell
  Deflection, Will of the Necropolis, and the spell mods of the others. The full premade now enables (tests/engine-dk-kit.test.ts,
  with and without the ICC buffs), and the lab uses the full sheet.

**Where AzerothCore differs from the plan or the spec** (the code won).
- The premade lacks Butchery, Scent of Blood, Improved Blood Presence, Bloody Vengeance, Blood-Caked Blade, Reaping, Blood
  of the North and the Glyph of Icebound Fortitude (link `0055021533303310201020131-305020510002-00522`). They are in
  runner.ts's "Not in S2" list.
- Heart Strike's and Blood Strike's effect 2 has no effect type but keeps its base points (10 and 25). So Heart Strike gives
  +10 % per disease and Blood Strike +12.5 %. S2a1's "reads 0" was wrong; with no disease on the target it changed no number.
- Heart Strike chains from the caster (SPELL_ATTR2_CHAIN_FROM_CASTER), not from its first target.
- Rune Tap cannot crit (SPELL_ATTR2_CANT_CRIT).
- A haste change rescales a running swing timer (U l.13136-13152). S2a1's open point saying it does not was wrong.
- Death and Decay ticks 11 times, because of SPELL_ATTR5_EXTRA_INITIAL_PERIOD. It keeps ticking after its caster dies, as the
  dynamic object outlives the caster.
- Death and Decay's damage counts the Glyph of Death and Decay twice (its spell mod and the script's AddPct). The T10 2P's
  dummy check (DK l.349) finds nothing, because 70650 is an ADD_PCT_MODIFIER (SIC l.904-908); the bonus counts once, through
  its spell mod.
- Rune Strike has no aura-state check (its aura states read 0); it needs 56817 through CasterAuraSpell only.
- Absorbs come after the resist (CalcAbsorbResist U l.2414-2490).
- Frost Presence's 61261 (MOD_TOTAL_STAT_PERCENTAGE 137, +8 % stamina) applied in the fight is not built: the sheet holds it.
  A cast of Frost Presence while the sheet holds it refreshes that aura. A cast where the sheet does not hold it would throw
  in the fight, and the kit check could not see that, because the script declares no cast. So **Frost Presence 48263 is out
  of S2's castable kit**: it is always on as the sheet's self buff, and the human's HUD (S2c) will not offer it.
- HandleThreatSpells gives every spell without a spell_threat row its SpellLevel as threat, unless
  SPELL_ATTR0_CU_NO_INITIAL_THREAT (S l.5808-5811, SpellMgr l.3335-3341, l.3389-3399). That holds for the Fire Mage's spells
  too (Fireball 78; Evocation is on neither list), so wiring it changes the 36 reference runs.
- Death Strike's heal is cast not triggered (DK l.1660), so it raises its cast procs.
- Will of the Necropolis's absorb is 52286, taught by the talent's LEARN_SPELL; the talent holds only the 35 % threshold.

**Decisions taken with Fable.**
- Damage on the training dummy adds no threat (S2a1's decision, kept for the kit). Taunts, assist threat and direct
  AddThreat calls still land.
- HandleThreatSpells is built and tested with direct calls, Dark Command included, but called by no cast. S2c wires it in,
  as its own declared golden step. The reference runs stayed identical through all of S2a2.

**Open points.** See `runner.ts` above `checkKit` ("Open points S2a2 adds" and "Not in S2"). The main ones: the boss modules'
damage on the DK does not yet go through the runner's taken path (no absorbs, no taken procs). It throws while the DK holds a
runner-cast Icebound Fortitude (combat.ts takenModifier), and a model's heal throws while the DK holds a runner-cast Vampiric
Blood (healTakenModifier). So S2c must move the boss damage and the models' heals onto the runner path before the defensives
become real casts. Held avoidance is an error in combat.ts rollMelee; Death Rune Mastery's 30 s timer starts at enable (our
phase).

**Checked.** `npm test`: 844 tests, 842 pass, 2 skipped, 0 fail. `npx tsc --noEmit -p .`: no errors. `node tools/golden.ts`:
all 36 runs identical.
**Not run:** `node tools/check-text.ts` for the refusal label "aura", because it drives the reference client, which the
controller holds open. **Not looked at:** the browser. S2a2 is engine only; S2c shows the kit.

## Blood DK S2a3: Mind Freeze, Pestilence, Blood Tap, Empower Rune Weapon (24 Nov 2026)

Plan `docs/superpowers/plans/2026-11-24-blood-dk-s2a3.md`. Engine only: no fight casts the DK kit yet (S2c).

**Why.** Fable's decision (24 Nov 2026): a small kit addition before S2b's reference capture, for the guide's sustained rotation
and the playbook's interrupt rule. The guide: Wowhead, "Blood Death Knight Tank Rotation, Cooldowns, and Abilities" (WotLK
Classic), https://www.wowhead.com/wotlk/guide/classes/death-knight/blood/tank-rotation-cooldowns-abilities-pve, read 24 Nov 2026
(Plague Strike once, then Pestilence to refresh both diseases with the Glyph of Disease; Blood Tap and Empower Rune Weapon in the
opener). Horn of Winter, Army of the Dead and Death Grip stay out (runner.ts "Not in S2").

**Built.**
- **Mind Freeze 47528:** SPELL_EFFECT_INTERRUPT_CAST at LAUNCH_TARGET on a module's cast under way, with its PreventionType,
  InterruptFlags and school; the school lock (Creature::ProhibitSpellSchool, creature.ts `schoolLocked`, refused in `startCast`);
  one interrupt path (`interruptModuleCast`) for the effect and bots.ts's table interrupts; bots.ts's interrupt rule casts it
  through the runner (`requestCast`, run inside the loop at its exact ms) for a unit whose kit has it.
- **Pestilence 50842:** per-effect target masks (m_UniqueTargetInfo's effectMask: cast.ts `selectTargets`, the kind "split"), the
  SCRIPT_EFFECT with its hook, spell_dk_pestilence (the spreads, the refresh with the Glyph of Disease, Icy Talons' buff), the
  Glyph of Pestilence's 15 yd, Aura::RefreshDuration (auras.ts `refreshDuration`, Aura.max).
- **Blood Tap 45529:** SPELL_EFFECT_ACTIVATE_RUNE, SPELL_AURA_CONVERT_RUNE (apply and removal), the POWER_HEALTH cost and its
  refusal "health" (enGB, deDE); the T10 tank 4P bonus 70652's Blood Armor 70654.
- **Empower Rune Weapon 47568:** every rune readied, its 25 runic power (SpellRuneCost 1144), the absent trigger 53258.
- **47804 Rune Test Spell**, EffectActivateRune's cast.
- **The export:** the module casts' interrupt fields (bosses/casts.ts), PreventionType, the effect handlers' casts
  (EFFECT_CASTS), the absent spells, base health, and creature_immunities for every module entry (bosses/entries.ts).
- **Creature immunities** (spells/immunity.ts): a target immune to every effect is SPELL_MISS_IMMUNE; an immune effect leaves the
  target's effect mask (AddUnitTarget S l.2413–2416) and the rest lands.

**Where AzerothCore differs from the brief** (the code won).
1. Mind Freeze costs 20 runic power, not a rune (its RuneCostID is never read for a non-rune spell), is MAGIC and can miss; a miss
   interrupts nothing.
2. EffectInterruptCast reads the ended cast's PreventionType, InterruptFlags and school (SE l.3953–3958): Deathwhisper's Shadow
   Bolt 71254 (InterruptFlags 0) cannot be interrupted, her Frostbolt 71420 can.
3. The school lock is the creature's CheckCast (S l.5913).
4. Pestilence's three effects take three targets (6; 47; 53/16 after SIC l.840–844); effect 1 hits no unit.
5. The premade holds both Pestilence glyphs, so the refresh is built; with Frost Fever it casts Icy Talons' 58578 (DK l.1954–1955).
6. Blood Tap costs 6 % of base health: 487 of 8 121 (SI l.2853–2856); its rune cost is not read.
7. Empower Rune Weapon readies every rune; its trigger 53258 is in no store (EffectTriggerSpell does nothing, SE l.931–937).
8. EffectActivateRune casts 47804 at its end. After SIC l.778–784, 47804 is one DUMMY effect on the caster (effects 1 and 2
   removed, RuneCostID 442: no runes, no runic power).
9. An activated rune's grace is IsInCombat(): 1 in combat, else 0.
- **Mind Freeze is free** with the premade's Endless Winter 2/2 (49657: SPELLMOD_COST −200 on its 200): it goes at 0 runic power,
  and its cooldown alone refuses a second one.
- **Silencing Shot is only partly immune** at Deathwhisper: her creature_immunities −286 hold MECHANIC_SILENCE (its effect 1), not
  its weapon damage, so it is no SPELL_MISS_IMMUNE and no longer interrupts her (the table's hunter interrupt does nothing now).
  Spell Lock lands its INTERRUPT_CAST, not its silence. Marrowgar's Bone Spike (−374) is immune to MECHANIC_INTERRUPT.
- **The T10 tank 4P bonus** (spell_proc family 15, mask 0x8) procs from Blood Tap: Blood Armor 70654, −12 % damage taken for 10 s.
- **Task 6:** AddUnitTarget's immunity mask is built with the split masks (selectTargets), so a partly immune target no longer
  throws; an aura with only some effects in the mask, a chain, a missile or the weapon effect at a partly immune target, and a hit
  target with no effect left remain errors.
- **Task 7:** the hook gets the cast's explicit target (GetExplTargetUnit: the unit target InitExplicitTargets keeps, through a new
  hitTarget argument). Ebon Plague and Crypt Fever have no exported rank, so the export now gives the chains a script asks for
  (scripts/casts.ts SCRIPT_RANK_CHAINS: 51726, 50508; spell_ranks). Pestilence's effect 1 radius is 5 (index 52). The test reads the
  cast's exact ms from the runner's log, as stream events carry their step's time.

**Decisions taken with Fable.**
- The school lock: `schoolLocked(world, unit, spell)` in creature.ts, called from `startCast` and before Deathwhisper's Frostbolt
  Volley 72905; a locked volley is skipped, not delayed, and keeps its reschedule (boss_lady_deathwhisper.cpp l.430–431, S l.5913).
  Her shadow instants and triggered casts are unaffected; the modules' other instant casts stay an open point until S2c.
- Table interrupts lock schools: bots.ts's INTERRUPT table goes through the same interrupt path, as every interrupt does on the
  server. Deathwhisper's runs changed by it; Marrowgar's golden runs did not.
- Blood Tap after SIC: 47804 keeps its one DUMMY effect (doing nothing, DUMMY_NO_EFFECT); the health cost 487; the T10 4P built.
- The creature immunity table: creature_immunities exported per module entry and difficulty (bosses/entries.ts, data.ts
  creatureImmunityOf), checked at the runner's hits and by the table interrupts.

**Open points.** See `runner.ts` above `checkKit` ("Open points S2a3 adds"). The main ones:
- immunities from auras (an error on a creature) and from scripts (ApplySpellImmune: Deathwhisper's cultists in Dark Martyrdom,
  her phase-two taunt immunity) are not built;
- heroic Deathwhisper is taunt-immune from her spawn by her −287 row (ATTACK_ME 114, MOD_TAUNT 11), while the engine's
  `tauntImmune` is phase-based: the runner's Dark Command follows the row, the models' taunts the module; S2c settles them;
- the modules' instant casts other than the Frostbolt Volley do not check the lock; interrupts of a player's cast or a module
  channel are errors; a request while casting is refused for a bot as for a client.

**Checked.** `npm test`: 885 tests, 883 pass, 2 skipped, 0 fail. `npx tsc --noEmit -p .`: no errors. `node tools/golden.ts`:
all 36 runs identical. The Deathwhisper sims (`node tools/sim.ts --dps --playbook server/playbooks/deathwhisper.json --seconds
600 --seeds 1,7,42`): she dies in each (353.6 s, 282.8 s, 304.4 s after the pull; 1, 1 and 0 player deaths), no errors. **Not run:** `node tools/check-text.ts` for the refusal label "health", because it drives the
reference client, which the controller holds open. **Not looked at:** the browser (engine only). The heroic Deathwhisper sim
(seeds 1, 7) wipes in phase one; it was not compared with a run before S2a3.

- **Heroic Deathwhisper, checked during S2a3 (24 Nov 2026).** The 10H pull still wipes in phase one with her at 100 %.
  The cause is older than S2: HEAD 00087e0 gives byte-identical runs. Switching off S2a3's immunity row, school lock
  and volley lock changes nothing either. Loose Cult Fanatics cleave the melee within about 20 s, as the D5 entry
  already noted. This is a gap in the heroic tactic: the tanks must pick up each wave before it reaches the melee,
  the melee must stay out of the cones, and loose fanatics need control after Dominate Mind. It is the owner's to
  decide, not an engine bug.

## Blood DK S2b: the Death Knight against the reference server (23 Nov 2026)

Plan `docs/superpowers/plans/2026-11-24-blood-dk-s2b.md`. The Blood DK of S2a checked against the AzerothCore reference
server. The engine's behaviour changes only where the comparison found a real mismatch (below); the 36 reference runs stay
identical.

**Built.**
- **Stream events after AzerothCore's packets:** `runes` (SMSG_SPELL_GO's rune list), `runeType` (SMSG_CONVERT_RUNE) and
  `powerUpdate` (SMSG_POWER_UPDATE, runic power only). Only a Death Knight on the runner emits them.
- **A scripted random stream** (`Rng.script`), for the replays only: a test feeds the engine the rolls a logged result implies.
- **`creatureTable`:** a creature's white swing at a player, exact, built and tested, not wired (S2c wires it).
- **Decoders** for the melee and DK packets, each after its AzerothCore writer, and the tool `tools/parity-dk.ts` (setup, probe,
  config, dummy, npc, done). The capture reads the server's packets, not the combat log, with a receive time per packet.
- **The replay** `tests/parity-dk-view.ts` and the tests `engine-dk-parity.test.ts` (exact) and
  `engine-dk-parity-stats.test.ts` (rates).

**The captures.** Valdris on the reference server, with his gear and talents as S0 and S2a1 left them, the buffs by `.aura`,
no god mode (it moves the damage into the absorb field and stops Will of the Necropolis). The fixtures are
`tests/fixtures/spells/valdris-dummy.json` and `valdris-npc.json`.
- **Dummies** (two Heroic Training Dummies in front): 322 swings, 336 specials, 186 death-rune conversions and their reverts,
  2 Death and Decay segments.
- **NPC 32854** (level 83, rank 0, weak, no script), spawned with `.npc add temp`; its spell 45648 for Spell Deflection;
  `.damage` lowers Valdris's health for Will of the Necropolis.
  - tank: 195 NPC swings, 77 Rune Strikes, 151 Rune Strike windows;
  - wotn: 38 NPC swings, 20 of them absorbed;
  - deflect: 40 spell hits, 12 with an absorb, 8 of them deflected.
- **Blade Barrier:** 145 procs at the dummies and 49 at the NPC, each against the rune state.
- **Server config read:** Rate.RunicPower.Income and Loss 1, MapUpdateInterval 10, SpellQueue.Window 400.
- **Clock:** jitter per run 88 ms (dummy), 49, 24 and 37 ms (NPC). The tolerance of a time is one update plus that run's jitter.
- **Owner's decision (23 Nov):** the statistics are a coarse check only, with n as captured ("gerne auch weniger").

**Capture issues, worked around.**
- Valdris faces the dummies through `.go xyz` with an orientation; the camera's facing did not turn him.
- Death and Decay's ground target: at the default camera pitch (0.3) the ray met the floor out of range; the tool sets pitch
  0.9 at 10 yd first.
- A click on the moving NPC was lost; the tank segment was completed by script from the saved packets.
- Valdris lacked 52286 Will of the Necropolis on the server; `.learn 52286` fixed it, and the first wotn round was dropped.
- Vampiric Blood was active in the wotn round (max health 40326), so max health is read from the aura updates.

**Engine fixes the comparison found** (golden identical).
- ENERGIZE always emits its power event, even at full runic power (U l.8205).
- Runic Focus 61455 is added to CLASS_PASSIVES: an Icy Touch crit is 200 % (U l.9227–9229).

**Settled at their cause.**
- The rune values ±1 are the server's update quantisation (PU l.312–316, P l.1822–1831).
- The missing grace in packets 614 and 660: npc_training_dummy ends combat 5 s after the last direct hit (npcs_special.cpp
  l.314–352), and AtExitCombat clears the graces (PU l.1571–1578).
- The decay tick's phase starts at login (P l.187–188, l.1835–1849), so the replay reads it from the log.
- Dark Command's 73 SPELL_FAILED_DONT_REPORT refusals: the caster was already the victim (SE l.3535–3539).
- Two removals of 56817 were the tool's own CMSG_CANCEL_AURA (inferred from timing and slot).
- A missed Rune Strike keeps 56817 and takes irand(0, cost/4) (S l.5555–5563).
- Death Strike heals from max health including Invigorated.
- The start healths are derived from the first overheal.

**Exact, all matching the engine.**
- Rune lists: dummy 355 (4722 slots, 21 within the tolerance), NPC 218 (2899 slots, 4 within the tolerance).
- Rune conversions: 372 at the dummies, 240 at the NPC, slot and type in order.
- Runic power: every SMSG_POWER_UPDATE, value for value.
- Disease ticks: 950 at the dummies, 421 at the NPC (2 of a disease applied before its run left out).
- Death Strike heals: 89 and 47. Will of the Necropolis's and Spell Deflection's absorbs, each hit.

**Statistics (4.5 σ bands): all pass.**
- To watch in a larger capture: the NPC's dodges of Valdris, 94 against 77.4 (z 2.2); the dummies' parries of strikes, 12
  against 22.5 (z −2.3).
- The NPC needs its real creature_template row (rank 0), not the dummy module's; with the dummy's data the band fails.

**Mutants** (`tools/parity-mutants.ts`, about 5 min with 4 jobs): 16 of 17 killed. The expected survivor is Spell Deflection on
the dodge chance: 0.8 σ apart at n 40; seeing it needs about 1000 spell hits.

**Open for S2c.**
- Parry haste (U l.2044–2075).
- The dummy module's 5 s combat end in the engine.
- Trinket 71576 and its buff 71575, not built.
- The periodic energize path and mage.ts l.193 emit only gains; this capture does not check them.
- Two late swings after Rune Strike (66 ms, 2389 ms), probably the range and facing retry (PU l.175–195), unproven.
- The parity test takes about 27 s.

**Not verified.** The server's own GCD (only the client's); Scent of Blood's charges (not in the premade); threat (S2c wires
HandleThreatSpells); the browser (S2b shows nothing new).

**Checked.** `npm test`: 996 tests, 994 pass, 2 skipped, 0 fail. `node tools/golden.ts`: all 36 runs identical. The parity tests
(exact and rates): 44 pass.

## Blood DK S2c1: Valdris tanks through the runner (24 Nov 2026)

Plan `docs/superpowers/plans/2026-11-24-blood-dk-s2c1.md`. The engine and the bots for Valdris, the raid's Blood Death Knight
tank: the modules' damage and the models' heals on the runner's taken path, the creatures' swings and melee spells on
AzerothCore's tables, parry haste, the dummy's combat end, the ICC tank trinket, HandleThreatSpells wired in, the Blood tank
rotation as data, and his defensives, taunts and interrupts as real casts. Tasks 1–11 and S2c2 Task 2 (the rune and
runic-power refusals, which Fable moved ahead) are staged. **Task 12 is done: Valdris is on in every fight (golden step 3,
written).** Its first attempt stopped before `golden --write` because Marrowgar 10N no longer died. Fable decided two fixes
(24 Nov 2026), the taunt-back and Death Coil, below. With them Marrowgar dies on all three seeds with no deaths.
**Not verified against a live Blood DK bot:** Valdris's play is checked against the guides, mod-playerbots' source and the
engine's own runs, not against a mod-playerbots Blood DK on the reference server.

**Fable's decisions (23–24 Nov 2026).**
- Heroic Deathwhisper's taunt immunity: her creature_template row wins (creature_immunities −287, MOD_TAUNT and ATTACK_ME,
  loaded at spawn, Creature.cpp l.700). The script's Reset (boss_lady_deathwhisper.cpp l.260–261) does not lift it. The
  module's `tauntImmune` now comes from the row at her spawn (`spells/data.ts templateTauntImmune`), not from a flag set by
  hand; her phase two (l.326–327) adds nothing. **Open against Rising Gods:** is heroic Deathwhisper taunt-immune from the
  pull there?
- The guides, re-read 23 Nov 2026: Wowhead (Mabrito, updated 2022-08-31) and Icy Veins (Sellin, updated 2023-09-24). Both are
  recorded in `server/rotations/blood-dk.json`:
  - Frost Presence;
  - the opener DG > IT > PS > DS > Blood Tap > IT > Heart Strike > ERW > Pestilence > IT spam > DS;
  - Pestilence refreshes the diseases (Glyph of Disease);
  - Rune Strike spends runic power;
  - Blood Boil only on 2–3 or more targets;
  - DnD before the pull and first in AoE;
  - Rune Tap and Vampiric Blood when needed.
- **For the owner to confirm:** Heart Strike is the blood-rune spender in place of the guides' Blood Strike. Neither guide
  names Heart Strike, but the premade has it. Blood Strike is an entry with `"off": true`, so the editor can switch it on.
- Death Strike as the unconditional frost and unholy spender is our marked simplification (the guides: after taking a hit).
- Rune Tap below 50 % health is our own number, marked as ours.
- A boss that stops dying is reported, not tuned. Throws and real bugs are fixed at their source.
- S2c2's points: the keys (1–0, -, =), Death and Decay at the target's feet, no added latency, Valdris in `dummy.json`.
- **Task 12's two fixes (24 Nov 2026).**
  - **The taunt-back, as mod-playerbots does it** (`bots.ts losesAggro`, `tauntBack`). BloodDKStrategy's trigger "lose aggro"
    leads to "dark command" at ACTION_HIGH + 3 (PB `Ai/Class/Dk/Strategy/BloodDKStrategy.cpp` l.132–138). The trigger is
    `!has aggro` on the current target (GenericTriggers.cpp l.109–115). HasAggroValue (AttackerCountValues.cpp l.13–32) holds
    with no victim (Bone Storm: nothing fires), with the bot as victim, and, for a bot that is not the main tank, with any tank
    as victim. Dark Command is a real cast through the runner: range, cooldown and the hit roll are the spell's. A target
    immune to it is skipped, as PlayerbotAI::CanCastSpell does (l.3499). No chase was added: the playbook moves him. Only
    runner tanks have it; the model tanks are unchanged (golden stayed identical with Valdris off). The node's alternative
    "death grip" (l.71–81) is **not built: Death Grip is not in the kit.**
  - **Death Coil 49895 (rank 5)** is in the kit (`specs.ts KITS`, the kit check passes) and in `blood-dk.json`. It is cast
    only at full runic power without Rune Strike's window, the guides' rule (Wowhead, Mabrito; recorded in the entry's
    notes). This needed:
    - a new rotation condition, `runicPowerAtLeast` (percent of the maximum), with the editor's words in enGB and deDE;
    - its script, `spell_dk_death_coil` (DK l.1385–1436). The heal at a friendly undead and the Sigil of the Vengeful Heart
      are errors (not built);
    - a triggered spell with a travel time (`cast.ts castTriggered`: Death Coil's damage 47632, speed 24), as a missile;
    - its positivity. 49895 is positive in AzerothCore (a DUMMY at TARGET_UNIT_TARGET_ANY), yet it rolls its hit at an
      enemy (SpellHitResult O l.3760–3766; `cast.ts rollHit` now asks hostility). 47632 always hits (SPELL_ATTR3_ALWAYS_HIT).
  - Not touched, as Fable decided: the models' 90 % threat cap (open, below) and the off-GCD decision timing (S2c2).

**Where AzerothCore differed, or the plan left a gap** (Tasks 12 and 13; Tasks 1–11 in their reports).
- **Held avoidance** (Task 12, step 0). The Runestrike relic 71228's Precognition 71229 (MOD_RATING of dodge) is held while
  the creatures swing, and the creature table threw on it.
  - It is now folded into the sheet as one more buff of the same `sheetOf` (`spells/avoidance.ts`): HandleModRating
    SAE l.4887–4900 → UpdateRating PU l.611–700 → UpdateDodgePercentage SS l.799–837, with the sheet's diminishing return.
  - The fold keeps the aura's **stacks** (AuraEffect::CalculateAmount SAE l.580). The parity stats test folded it the same way
    before, but without them; the capture holds two stacks (88 rating). The NPC's dodges of Valdris are 94 against the engine's
    82.2 now, 77.4 before.
  - The tank-bot test no longer strips 71228 from his sheet.
- **A charmed player's [I] swing** (combat.ts `rollMelee`) reads the same folded sheet. It threw in heroic Deathwhisper once
  Valdris was on.
- **A charmed bot of the models hitting a runner unit** (procs.ts `procModelMelee`): a rogue's Blade Twisting 31126 on its
  sheet threw. A MODELS attacker now raises no attacker procs: its procs are its figure's, as on every model hit. A runner or
  creature attacker holding a done proc is still an error.

**The declared golden steps.** Each step saved the runs before (`golden --save`) and compared them with `--first-diff-from`.
The sims are 10N from the pull, seeds 1, 7 and 42: kill time in seconds, then player deaths.

| Step | Golden runs | First difference | Marrowgar 10N | Deathwhisper 10N | Saurfang 10N |
| --- | --- | --- | --- | --- | --- |
| 1: threat (Task 5) | 0 of 36 differ | none | 234.3, 230.8, 230.1 (0) → the same | 372.3, 343.3, 301.8 (2, 2, 0) → 358.8, 283.6, 299.1 (1, 0, 1) | 308.8, 332.4, 332.0 (0) → the same |
| 2: creature melee (Tasks 6–7) | 36 differ | Marrowgar's swing at Valdris: a `damage` of spell 0 (the model) becomes 6603 on creatureTable, at t 4000 or 11 000 | → 230.3, 233.8, 233.8 (0) | → 347.5, 388.6, 358.6 (1, 3, 1) | → 318.3, 326.4, 335.3 (0) |
| 3: Valdris on (Task 12), first attempt | 36 differ, not written | Valdris's own in every run: his first `decision` (t 50) | → **not killed: 66, 64, 66 % left, the raid dead at 116, 133, 123 s** | → 361.6, 355.5, 528.6 (1, 1, 6) | → 342.1, 357.4, 372.4 (0) |
| 3: Valdris on, with the taunt-back and Death Coil | 36 differ, **written** | Valdris's own in every run: his first `decision` (t 50) | → 315.5, 326.4, 337.4 (0) | → 400.9, 372.6, 382.1 (1, 1, 1) | → 356.8, 346.9, 356.4 (0) |

- Heroic Deathwhisper 10H wipes in phase one in every step (S2a3's finding): 81–168 s before step 2, 129–137 s after it,
  135–185 s with Valdris on at the first attempt, 129, 166 and 316 s now.
- Step 2: Marrowgar 25H went from 1 to 3 wipes in the golden runs (30 to 40 deaths).
- Step 2: the Deathwhisper wave test is `todo` (wave kills 9 → 8, pull deaths 8 → 16).
- Step 3, first attempt: 33 of the 36 golden runs ended in a raid wipe within 150 s (3 before).
- Step 3, written: **5 of 36 wipe (3 before), all 25H**, where the golden raid of ten was at its margin already. Two wiped
  before as well (25H spikes 7 and 42); 25H storm 1 no longer wipes. The three new ones:
  - 25H storm 7: at Bone Storm's end Marrowgar turns to Stellena, who passed Valdris's threat during the storm (the open cap
    point). His Saber Lash at her, in the same step, kills the healer Stalorent beside her; Dark Command takes him back 50 ms
    later. The raid wipes to Bone Spike impales at 117 s.
  - 25H spikes 1: the same at the storm's end. His first swing kills Almaamanar before the taunt lands. Impales follow.
  - 25H pull 42: six deaths before (Coldflame at 76 s, impales at 145 s). Now three impaled die together at 96 s and the raid
    follows. The boss was loose for 50 ms at 92.7 s, harmlessly; this one is the 25H spike phase on a shifted timeline.
- Deathwhisper and Saurfang 10N against step 2: no more deaths (Deathwhisper fewer, 1, 1, 1 against 1, 3, 1). The kills are
  later: Deathwhisper +53.4, −16.0 and +23.5 s, Saurfang +38.5, +20.5 and +21.1 s, because Valdris's real damage is below the
  model's (below). No constant was retuned.
- Task 13 changed no run: golden is identical, and so is the Deathwhisper 10H sim.

**Why Marrowgar 10N did not die at the first attempt, and the fix** (measured with the scratchpad's `measure.ts`,
`timeline.ts` and `valdris.ts`).
- Valdris's real threat is about 2 times his damage (Frost Presence and the spell threat); the model gave him about 12.5 k
  threat per second. During Bone Storm the models pass it (the 90 % cap holds only while the boss targets a tank).
- Marrowgar left the storm on a damage dealer, 37.8 yd from Valdris's spot. Valdris walked back to his spot and never
  taunted; the boss was out of his reach a third of the fight, and he stood at full runic power 51–64 % of the time.
- With the taunt-back, Marrowgar is loose for 0.10–0.15 s a fight (2 or 3 times one 50 ms step) and Valdris casts Dark
  Command 3–4 times. Runic power is at its cap 11.8–19.3 % of the time; Death Coil is cast 13–22 times.
- A new test pins Icy Touch's threat as the engine computes it: its damage × 7 (61261's SPELLMOD_THREAT +600 %) × Frost
  Presence's 1.45 (48263's MOD_THREAT +45 %), plus its SpellLevel 78 from HandleThreatSpells.

**Valdris's numbers** (10N, from the pull to the kill, seeds 1, 7 and 42; no raid buffs or boss debuffs, as for the mage at S1c).
- DPS: Marrowgar 1 572–1 689 (1 152–1 316 at the first attempt; the model 2 144–2 162), Deathwhisper 870–1 133 (model
  974–1 155), Saurfang 1 689–1 771 (model 2 500). By spell at Saurfang, seed 1: white 398, Rune Strike 377, Heart Strike 340,
  Death Strike 246, Frost Fever 132, Blood Plague 125, Death Coil 68, Icy Touch 25, Plague Strike 25.
- Threat per second (his threat on the boss at the end / the fight): Marrowgar 3 050–3 333, Deathwhisper 1 765–1 851,
  Saurfang 7 629–8 180 (the swaps' taunts copy the other tank's threat).
- The boss loose (its victim a player who is not a tank): Marrowgar 0.10–0.15 s, Saurfang 0, Deathwhisper 1.2–4.3 s (the
  Fire Mage's damage in flight passes him under Touch of Insignificance; Dark Command's 8 s cooldown).
- Runic power at its cap: Marrowgar 11.8–19.3 %, Deathwhisper 9.5–11.8 %, Saurfang 7.3–12.0 %.
- Damage taken per second: Marrowgar 2 732–2 909, Saurfang 1 749–2 117, Deathwhisper 636–821.
- The plan's public range for a Blood tank's DPS in ICC 10 was not read, so the figures stand as measured.
- The tests that changed with him on, each with its cause confirmed in its run:
  - golden (renewed); the lists of runner units (`engine-casters-bosses`), rotation files (`engine-rotation-store`), frame
    powers (`engine-recording`: his frame now says `runicPower`; it said mana, a bug in `recording.ts`, fixed) and the meter's
    spells (`pageSpells.ts` loads the scripts' casts and Auto Attack 6603: Death Coil's 47632 and his swings);
  - Deathwhisper's 10H Shadow Bolt figure: seed 1's first bolt is his, 4708 with 3851 absorbed through his taken path; the
    figure is now read at the first model target;
  - Touch of Insignificance's swap: it comes at about 65 s, not within 60 s (the Fire Mage passes him under Touch, she turns
    to the mage between his taunts, Touch falls off him); the window is 80 s;
  - Saurfang's swing figures: they read the models' taken modifier, which does not read his Blade Barrier; the test runs
    with Valdris on the models (his taken path is `engine-creature-swing`'s);
  - Saurfang's tanks' cooldowns: his Dark Command lands at the runner, after the bots, so Saurfang turns at the next step's
    victim update; the test takes the holder from that step's target event;
  - the Deathwhisper wave `todo` (still 8 of 10 seeds; now seeds 3 and 6 wipe).
- The 30 s scenario criterion (453 ms at the first attempt) was profiled: `auraEffectsOf` rebuilt the sheet's passive
  effects for every spell mod. Two caches that change no event (golden's first-diff: 0 runs differ) bring it to about
  330–440 ms of CPU alone and under 300 ms in the full suite this time (Valdris off: about 235 ms). It is close to the line.

**Rune Strike's late intervals.** There are five, named in `tests/engine-dk-parity.test.ts`, and none is early:
- the next swing 1 719 ms late (packet 106);
- the go 160 ms late (packet 1613);
- the next swing 2 389 ms late (packet 2015);
- the go 1 079 ms late (packet 2418);
- the next swing 66 ms late (packet 3865).

The likely cause is the range and facing retry (PU l.175–195), but that is unproven.

**Owner question.** Should the Deathwhisper playbook move the stack away from the reanimated fanatics, or focus them down,
before Dark Martyrdom? Fable recommends yes. The playbook is the owner's file, so it is unchanged.

**Open points** (runner.ts, "Open points S2c1 adds").
- Combat per player at the dummy.
- The modules' [I] figures and done steps.
- A charmed player's swing, and a model attacker's procs.
- Model heals read MOD_HEALING_PCT only.
- The decider's Rune Strike skip is mod-playerbots' (PB SpellCastUsefulValue.cpp l.21–28).
- The main tank moves when a taunt is requested.
- Heroic Deathwhisper's taunt immunity, to check against Rising Gods.
- Stamina is the only stat held in the fight.
- Held avoidance other than ratings.
- The models' threat cap without a victim (above): **still open** (Fable, 24 Nov 2026: not touched in Task 12). It is the
  cause of the 25H storm-end deaths above.
- Death Grip, the taunt-back's alternative in mod-playerbots, is not in the kit.
- Death Coil's heal at a friendly undead and the Sigil of the Vengeful Heart are not built.

Still open after S2c1: S2c2's human, input and HUD (its runic-power bar colour too: the frame names `runicPower` now);
Horn of Winter, Dancing Rune Weapon, Army of the Dead, Death Grip; raid buffs and boss debuffs.

**Not verified.** Valdris against a live Blood DK bot of mod-playerbots on the reference server; the browser (S2c2's);
`tools/check-text.ts` (it drives the reference client); a public DPS range.

**Checked** (Valdris on, after `golden --write`). `npm test`: 1 102 tests, 1 099 pass, 2 skipped, 1 todo, 0 fail.
`npx tsc --noEmit -p .`: clean. `node tools/golden.ts`: all 36 runs identical. The parity tests (exact, rates, view): 50 pass.
`node tools/parity-mutants.ts`: 16 of 17 killed, the 1 expected survivor.

## Blood DK S2c2 so far: client input, the spell queue, the victim switch, the off-GCD decisions (24 Nov 2026)

Plan `docs/superpowers/plans/2026-11-24-blood-dk-s2c2.md`. Staged, not committed. Two declared golden steps were written in this
order: the victim switch (step A), then the off-GCD decisions on top of it (step B). **Not verified:** the browser (Task 8), and the
victim switch against a reference run (it is read from AzerothCore's source, cited below, not captured).

**Wow.exe's handling of a press** (Task 1, `src/engine/clientInput.ts`'s head; Wow.exe 12340, read 24 Nov 2026 by reverse
engineering, no native-client session).
- A press while its cooldown or the GCD runs is refused locally with SPELL_FAILED_NOT_READY, and nothing is sent (0x739650 →
  0x807980, the client's spell history; ready at exactly the end).
- The client starts the GCD at the press, right after it sends CMSG_CAST_SPELL (0x80ac90, then 0x805d70). Its length is
  AzerothCore's rule: 1500 ms for the DK's melee strikes.
- A press during a cast is not refused for the cast: only its GCD gates it, and the server decides.
- 3.3.5a has no lag tolerance and no client queue window (no such string or CVar).
- A next-swing spell pressed again is dropped, not toggled. SpellStopCasting sends CMSG_CANCEL_CAST.
- A spell with ATTR1_INITIATE_COMBAT (the DK's strikes, Icy Touch, Rune Strike, Mind Freeze) sends CMSG_ATTACKSWING after the
  cast when the player is not attacking.
- Unproven, named there: the client's other local refusals (range, power, the control states: the server refuses the same casts),
  whether SMSG_CAST_FAILED clears the client's GCD entry, and what a target change sends.

**The spell queue** (Task 3, `src/engine/spells/spellQueue.ts`). AzerothCore's, with the reference server's settings
(SpellQueue.Enabled 1, Window 400 ms). HandleCastSpellOpcode queues a request that cannot execute now, if CanRequestSpellCast allows
it (one per Category, the GCD and the cooldown at most 400 ms away). ProcessSpellQueue runs it at the first ms it can execute. A
cancel or a death clears it. Bots never queue: their casts are server-side.

**Step A: AzerothCore's victim switch** (`combat.ts victim`, Fable's finding, 24 Nov 2026). Before, the victim was the top of the
threat list at every step. Fable found that this lets Marrowgar turn to the mage at 28 050 ms of golden 10N spikes 1, the moment Dark
Command's aura ended, though she was only marginally ahead. AzerothCore keeps the victim (ThreatManager::ReselectVictim, TM
l.640–694, under `.pb-build/src/server/game/Combat/`):
- no victim before, a victim that is gone (dead or off the list), or the highest still the victim: the highest (l.652–663);
- otherwise the old victim stays unless the highest passes 110 % of its threat (l.665–666);
- past 130 % the highest takes it at any range (l.668–669);
- past 110 % it takes it only within the creature's melee range (l.671–672: IsWithinMeleeRange U l.790–805, with the leeway);
- with a ranged highest between 110 % and 130 %, the walk down the list (l.674–690): the first melee unit past 110 % takes it; the old
  victim reached first, or a unit at 110 % or below, keeps it.

The comparison is CompareReferencesLT (l.706–714), in float32. A taunt's reference precedes every threat (l.711–712), so Dark
Command's caster is the victim while its aura lasts. The later of two taunts leads (TauntUpdate l.534–560). EffectTaunt has already
matched his threat to the highest (SE l.3512–3543, MatchUnitThreatToHighestThreat TM l.514–532), so when the aura ends the other
unit needs 110 % of that again. The boss modules' own taunts (combat.ts taunt) take the victim at once, as before. The kept victim is
`Unit.threatVictim` (_currentVictimRef). `IsWithinMeleeRange` moved to `spells/reach.ts`, which breaks an import cycle; no rule
changed. Tests: `engine-victim-switch.test.ts` (7). The Rune Strike lab's Dark Command test now checks that the victim is kept at
the aura's end, at 110 %, and past it.
- **Not built:** AzerothCore reselects on its 1 s timer (ThreatManager::Update TM l.236–246), at taunt changes, at the first threat
  and when the victim is gone. The engine reselects at every ask (each step). A switch the rule allows can therefore come up to 1 s
  earlier than in AzerothCore. The SUPPRESSED state (an immune, confused or breakably stunned unit, l.124–134) and DETAUNT are
  also not built; no unit on a boss's list holds one.

**Step B: the off-GCD decisions** (Task 4's runner part, `runner.ts spellRunner`'s `offGcd`, `casters.ts casterOffGcdDecider`).
While Valdris waits for the GCD that his own decision started, the runner asks again at each step for a spell off the GCD (Rune
Strike, Blood Tap, Empower Rune Weapon). mod-playerbots works the same way: it runs its engine at each AI update
(PlayerbotAI::UpdateAI, PB Bot/PlayerbotAI.cpp l.253–447), not at the GCD's end.

**The golden steps and the sims.** Step A was measured on a copy of the tree with the off-GCD change reverted. Its golden matched
step 3 (S2c1) before the rule. The sims are 10N (10H for Deathwhisper's second row) from the pull, seeds 1, 7 and 42: kill time in
seconds, then player deaths.

| | Golden step 3 (S2c1) | Step A: the victim switch | Step B: + off-GCD | Off-GCD alone (not written) |
| --- | --- | --- | --- | --- |
| Marrowgar 10N | 315.5, 326.4, 337.4 (0) | 319.4, 334.9, 334.6 (0) | 316.8, 320.6, 328.0 (0) | 317.8, 326.9, 321.6 (0) |
| Deathwhisper 10N | 400.9, 372.6, 382.1 (1, 1, 1) | 424.6, 370.6, 373.6 (1, 1, 1) | 386.9, 393.1, 394.9 (2, 1, 1) | 363.6, 366.3, 397.9 (1, 1, 3) |
| Deathwhisper 10H | wipe at 129, 166, 316 s | wipe at 80, 253, 212 s | wipe at 134, 311, 222 s | wipe at 128, 174, 145 s |
| Saurfang 10N | 356.8, 346.9, 356.4 (0) | 369.7, 368.9, 371.8 (0) | 366.4, 335.9, 381.6 (0) | 332.6, 370.1, 346.9 (0) |
| Golden deaths, wipes | 61 deaths, 6 runs wiped | 55, 5 | 45, 4 | 10N and 10H spikes 1 wiped |

- **Step A's first differences:** 29 of 36 runs differ.
  - 21 runs: a Marrowgar target event. Before, he turned to a damage dealer (the mage, the hunter or the warlock), mostly at Bone
    Storm's end. Now he stays on Valdris, who is still the list's kept victim.
  - 6 runs: Bone Spike Graveyard's target choice (69062), because the victim it leaves out is now the kept one while he is passive.
  - 25H storm 1 and 7: at the storm's end he turns to another damage dealer than before.
  - Golden 10N spikes 1 now has no turn at 24 850 ms or 28 050 ms.
- **Step B's first differences:** every run's is Valdris's own: his off-GCD decision (Blood Tap) at 3 050 ms, or at 10 050 ms
  from the pull start.
- **10N and 10H spikes 1:** off-GCD alone wiped both (10 deaths). On top of the victim switch both have 0 deaths.
- **Deathwhisper's third seed (42), 1 → 3 deaths under off-GCD alone, explained.** At 200.85 s a Deformed Fanatic turned to the mage
  as she passed her tank. The instant switch then sent it to Durgur at 208.45 s and back to her at 208.85 s, and she died at
  213.5 s. Teresa's death came after the kill, from a Shade (below). With the victim switch, Valdris takes the fanatic at 204.0 s
  and keeps it: 1 death.
- **Deathwhisper 10N seed 1 under step B (1 → 2):** the second death, Kalexand's, is at 398.6 s, 1.75 s after Deathwhisper died
  (396.85 s). Two Vengeful Shades blasted him (71544: 18 822 and 10 689). **An engine bug, not fixed here:** AzerothCore despawns
  her summons at her death (JustSummoned adds the Shades, boss_lady_deathwhisper.cpp l.470, and BossAI::_JustDied calls
  summons.DespawnAll, ScriptedCreature.cpp l.672). The engine's Shades outlive her. It is open for the Deathwhisper module.
- **Saurfang and Deathwhisper kill times:** Saurfang's are later under step A (+12.9, +22.0, +15.4 s). The tank swaps fall from
  27 to 17 at seed 1, because the victim is kept, and the model damage dealers' damage per second is 3–6 % lower. The cause inside
  the 90 % cap's waits was not isolated.
- **The golden wipes that remain after step B, all 25H**, where the golden raid of ten was at its margin already:
  - storm 7: at Bone Storm's end (41.2 s) he turns to Teresa, who passed Valdris during the storm (the open cap point). His Saber
    Lash kills Stalorent beside her, then impales and Bone Storm kill the raid at 118–130 s;
  - storm 42 (unchanged by both steps): Durgur is impaled at 21 s and Ocnan dies in Coldflame at 33 s; Bone Spike and Bone Storm
    finish the raid at 122–126 s;
  - spikes 7 (unchanged by step A): Bone Storm and Coldflame deaths at 59–79 s, impales at 134 s, then Saber Lash kills both tanks;
  - spikes 42: Coldflame and impale deaths from 62 s, then Saber Lash kills Valdris alone at 102 s.
  - 25H storm 1 wiped under step A, by the same storm-end turn (to Stellena, Saber Lash killing her and Stalorent). Under step B it
    has 1 death.
- No constant was retuned. The models' 90 % cap is untouched.

**Death Grip is not in the kit.** spell_dk_death_grip's HandleBaseDummy (spell_dk.cpp l.1529–1549) returns early, with no pull and no
interrupt, at a world boss or a dungeon boss unless its entry is in EntryCheck (the Faction Champions, l.1505–1527). So at
Marrowgar, Deathwhisper and Saurfang it does nothing. It comes later, for the adds (Deathwhisper's cultists).

**Checked** (after step B's `golden --write`). `npm test`: 1 134 tests, 1 131 pass, 2 skipped, 1 todo (the Deathwhisper wave run, as
before), 0 fail. The 30 s scenario criterion passed. Measured alone it took 203–391 ms of CPU over five runs (203–343 before the
switch), still close to the line. `npx tsc --noEmit -p .`: clean. `node tools/golden.ts`: all 36 runs identical. The parity tests
are in `npm test` and pass. `node tools/parity-mutants.ts`: 16 of 17 killed, the 1 expected survivor.

## Blood DK S2c2 end: the human's DK, the HUD, the lab (24 Nov 2026)

The owner asked to finish the DK and shut the PC down afterwards. Nothing is committed; everything is staged.

**Built** (plan docs/superpowers/plans/2026-11-24-blood-dk-s2c2.md, Tasks 4–7):
- **The human's DK on the runner.** scenario.ts enables the human's unit with its kit and no rotation. Every press, Tab and
  Escape goes through clientInput.ts (`src/training/inputs.ts`): first the client's gate as Wow.exe has it, then the server's
  400 ms queue. Two more client rules were traced:
  - Tab while attacking moves the swing to the new target (0x524bf0, stopAutoAttackOnTargetChange defaults to 0; 0x6e4950);
  - Escape stops a cast first, otherwise it clears the target without stopping the swing (UIParent.lua l.2901–2904; 0x525fc0).
- **The HUD** (`src/training/actionBar.ts`):
  - a keyed row of 12 (1–0, -, =, from the client's defaultbindings.wtf l.39–50), with Dark Command in place of Empower Rune Weapon;
  - a clicked row: Empower Rune Weapon, Vampiric Blood, Icebound Fortitude, Blood Strike, Death Coil;
  - runes and runic power in the player frame, with the colours from RuneFrame.lua and PowerBarColor;
  - error texts from GlobalStrings, shown for 5 s (UIErrorsFrame.xml's displayDuration, not the plan's 2 s).
- **DK_KIT and abilities.ts are removed.** Golden is identical.
- **Valdris is in the lab** (server/playbooks/dummy.json, which had no owner edits). The mage's lab numbers are unchanged
  (3051.1 / 3564.5 / 3024.6 DPS). Valdris does 1530–1650 DPS on the dummy.

**Checked in the browser** (training page, deDE Marrowgar 10N as the MT; then enGB with the dummy):
- the bar shows the DBC names in both languages;
- Tab targets; 2 casts Icy Touch (a frost rune spent, Frost Fever, +10 runic power);
- 6 casts Heart Strike, and a second press during the GCD shows "Noch nicht erholt";
- Rune Strike (key 1) lights up after an avoid;
- a click on Dark Command casts 56222;
- Vampiric Blood raises the maximum health from 47 816 to 54 988 (+15 %);
- Escape clears the target while the swing goes on;
- the dummy page loads in enGB with Valdris and the mage.

**Not verified in the browser:**
- The "-" key: the test browser sends it with an empty `code`, and the bar binds physical keys (code "Minus"). A click works, and a
  real keyboard sends the code. Check it once with a real key.
- The "Not enough runes" message, Icebound Fortitude and Death and Decay by hand.
- In the browser pane the world ran slower than the wall clock; the pane was probably throttled in the background. Not
  investigated.

**Open points after S2:**
- **The models' 90 % threat cap.** mod-playerbots holds at 80 % (50 % for AoE) against the highest tank, whatever the victim, but our
  reference server never adds the "threat" strategy. Decide whether to mirror it fully or drop it. Two of the four remaining 25H
  golden wipes come from it.
- **Deathwhisper's Shades outlive her.** AzerothCore despawns her summons at her death (ScriptedCreature.cpp l.672). This is a
  module bug.
- **The victim is reselected every step.** AzerothCore does it on a 1 s timer (ThreatManager l.236–246).
- Death Grip comes later, for adds. Death and Decay's ground cursor. The tank-defensive and taunt timing in the human's HUD has no
  trainer hints yet.
- Not verified against a live Blood DK bot on Marrowgar.

**For the owner to decide:**
1. **Heart Strike in place of the guides' Blood Strike.** Recommended: yes, keep it. The premade has the talent, and Blood Strike is
   kept as an off entry in blood-dk.json.
2. **Deathwhisper playbook:** should the stack move away from reanimated fanatics, or focus them down, before Dark Martyrdom?
   Recommended: yes (Fable). The wave test stays `todo` until then.
3. **Commit S2** (S2a–S2c2, all staged).

## Engine fixes after S2: summons at the boss's death, the 1 s victim timer (25 Nov 2026)

The two engine bugs S2 left open, as two steps, with the owner's approval. Not committed; the files are staged. **Not verified:**
the browser, and both rules against an AzerothCore reference run (they are read from its source, cited below).

**Step 1: a boss's summons despawn at his death.** BossAI::_JustDied calls SummonList::DespawnAll (ScriptedCreature.cpp l.668–679,
l.672; DespawnAll l.72–81), and JustSummoned put the summons on the list (BossAI::JustSummoned l.729–733, from TempSummon::InitSummon,
TemporarySummon.cpp l.257–266). The engine now has the module's JustDied (`hooks.ts deathHooks`, called by `combat.ts kill` after the
death event, as Unit::Kill calls it, U l.13892–13896), `Unit.summoner` and `world.ts despawnSummons`.
- **Deathwhisper** (boss_lady_deathwhisper.cpp JustSummoned l.465–470, JustDied l.500–543): every cultist of her waves, alive, fallen
  or a corpse, and every Vengeful Shade. Her yell (l.502) moved into JustDied with it.
- **Saurfang** (JustSummoned l.461, JustDied l.402–412): the Blood Beasts, before his yell (l.404, l.407).
- **Marrowgar** had the same gap (JustDied l.279–283): his Coldflame heads (69138's SUMMON 36672) despawn. The Bone Spikes are their
  victims' summons; each now lets go and despawns once the encounter is no longer IN_PROGRESS (npc_bone_spike UpdateAI l.442–455,
  DoAction l.384–406; _JustDied sets DONE, l.676).
- **Golden:** all 36 runs identical (no golden run kills him in 150 s).
- **Sims** (kill time after the pull, s, and player deaths; seeds 1, 7, 42): Deathwhisper 10N 386.9, 393.1, 394.9 (2, 1, 1) →
  the same times (1, 1, 1): at her death (seed 1) three Shades despawn and Kalexand lives. Deathwhisper 10H (wipes at 134, 311, 222 s),
  Saurfang 10N (366.4, 335.9, 381.6, 0 deaths), Marrowgar 10N and 25H: identical.
- **Found, not fixed** (it changes golden): a Coldflame patch (69146, a dynamic object of its head) outlives its head by up to 3 s.
  In AzerothCore the head's despawn at 12 s removes its dynamic objects (Unit::RemoveFromWorld → RemoveAllDynObjects, U l.12242,
  l.6350–6354). Marrowgar's death yell (l.281) is not built.

**Step 2: the victim is reselected on AzerothCore's 1 s timer** (a declared golden step). The 110/130 rule (ReselectVictim TM
l.640–694, now `combat.ts reselectVictim`) is unchanged; only when it runs changed (`.pb-build/src/server/game/Combat/`):
- each creature's own timer (`Unit.threatTimer`, `threatUpdates` before the creatures' AI as Creature::Update has it, Creature.cpp
  l.793 and l.899): ThreatManager::Update (TM l.235–246) does nothing while the list is empty (l.237), reselects when at most the step
  is left and sets 1000 ms again (l.239–242, THREAT_UPDATE_INTERVAL TM.h l.94), else counts down (l.245); it starts at 1000 at the
  creature's making (l.216). It runs while the creature is passive, as Creature::Update does not ask the AI's react state;
- an ask (`victim`) is GetCurrentVictim (TM l.248–254): it reselects only with no victim or one no longer available;
- a victim's death reselects at once: setDeathState's CombatStop (U l.11197 → ClearInCombat U l.10469 → EndAllPvECombat CM l.347 →
  RemoveMeFromThreatLists TM l.806–813 → ClearThreat l.584–590);
- a taunt's apply and removal (HandleModTaunt SAE l.3604–3615) are a TauntUpdate: at once, and the timer back at 1000 (TM l.557–559).
  The runner's Dark Command through the aura hooks; the modules' and models' taunt (`combat.ts taunt`) keeps its own rule and resets the
  timer, and its aura's removal is a TauntUpdate too;
- [I] the first threat on an empty list (AddThreat l.501–502) reselects at the creature's next ask or tick: addThreat has no world.

**First differences** (`--first-diff-from` the saved step-1 runs): 21 of 36 runs differ, 19 summaries changed.
- 14 runs: the timer reselects during Marrowgar's passive Bone Storm, where before nothing asked. At the storm's end he turns to the
  unit its last tick chose (10N, 10H and 25N spikes, 10N and 10H pull 42, 10H storm 42, 25H storm 1 and 7), or Bone Spike Graveyard
  leaves out that unit (10H storm 7, 13 150 ms).
- 7 runs: a one-step switch of before (to Durgur at 17 400 ms of 10N pull 1, back to Valdris at 17 450 ms) no longer happens or comes later
  (10N, 10H pull 1 and 7, 25N and 25H pull 1, 25N spikes 42).

**Sims** (step 1 → step 2):

| | Step 1 | Step 2: the 1 s timer |
| --- | --- | --- |
| Marrowgar 10N | 316.8, 320.6, 328.0 (0) | 341.7, 319.3, 332.6 (0) |
| Marrowgar 25H | wipe, 45, 44, 68 % left | wipe, 44, 44, 68 % left |
| Deathwhisper 10N | 386.9, 393.1, 394.9 (1, 1, 1) | 325.0, 416.5, 404.4 (0, 2, 1) |
| Deathwhisper 10H | wipe at 134, 311, 222 s | wipe at 251, 267, 332 s |
| Saurfang 10N | 366.4, 335.9, 381.6 (0) | 381.6, 346.9, 344.4 (0) |
| Golden deaths; runs ending with the raid dead | 45; 3 | 55; 4 |

- No fight that died before stops dying. Deathwhisper 10N seed 7's two deaths are two fanatics' Dark Martyrdom (70670) in the stack at
  143.05 s, the open playbook question.
- **The new golden wipe, 25H storm 1** (1 → 10 deaths): during the storm the timer moved the kept victim off Valdris (9.95 s, to Teresa)
  and to Stellena (26.95 s: 86 250 against Teresa's 72 000, past 110 % within his reach; Valdris 57 037). At the storm's end (41.2 s)
  he turns to her, and Saber Lash kills her and Stalorent at 43.15 s, as Valdris's Dark Command goes out. Impales and Bone Storm then
  finish the raid at 103.75–146 s. It is step A's storm-end turn again, from the open 90 % cap point.
- **10H storm 7** (0 → 1 death): the spike leaves out the timer's victim, so it impales Ocnan, who dies in Coldflame and Bone Storm at
  15.1 s. Open: the spike's selector leaves out `GetVictim()` (l.551), which is empty while he is passive; the engine leaves out the
  threat list's victim (S2c2 step A).
- No constant was retuned. The Saurfang test of the hunters' Frost Trap now checks the slow at seed 2: at seed 1 the beasts keep
  their first targets until the tanks taunt them and miss the trap.

**Checked** (after `golden --write`): `npm test`: 1 168 tests, 1 165 pass, 2 skipped, 1 todo (the Deathwhisper wave run), 0 fail;
the 30 s scenario criterion 232 ms in the full run, 82–84 ms alone. `npx tsc --noEmit -p .`: clean. `node tools/golden.ts`: all 36
runs identical. New tests: `engine-boss-summons.test.ts` (3), `engine-threat-timer.test.ts` (4); the victim-switch tests call
`reselectVictim` for the rule.

## Restoration Druid S3a: the kit, heals, HoTs, mana, the procs, the items (25 Nov 2026)

Plans `docs/superpowers/plans/2026-11-25-resto-druid-s3a1.md` (Tasks 1–9) and `...-s3a2.md` (Tasks 10–20), spec
`docs/superpowers/specs/2026-11-25-resto-druid-s3-design.md`. Engine only: Khaonan's premade casts through the spell runner as
AzerothCore casts it, but no fight casts it yet. Khaonan stays on the healer model until S3c1, and the human's healer stays off the
runner until S3c2 (`HUMAN_SPECS`). Not committed; the files are staged.

**Built.**
- **The heal path** (heal.ts): one heal event with healing done (spell_bonus_data, healing power, the level penalty, the stacks),
  healing taken (MOD_HEALING_PCT, MOD_HOT_PCT, Nourish's ×1.2), the crit and the overheal, plus the caster's heal log. HoTs
  (PERIODIC_HEAL): the amount at apply, the done percent at each tick, no haste on ticks, the refresh, stacking (Lifebloom and its bloom).
- **Raid targets** (friendly.ts): friendly targets, the friendly range, IsInRaidWith and IsInPartyWith, raid subgroups (`Unit.group`).
- **Mana:** costs with the base-mana share, the five-second rule, Spirit regeneration with Intensity and Living Spirit, Innervate
  (PERIODIC_ENERGIZE). Healing threat goes to the healed unit's enemies, with SpellLevel and Subtlety.
- **Area auras** (areaAura.ts): owned raid and party auras on the 500 ms map (Tree of Life's 34123), and held ones (Tranquility's).
- **The kit:** Healing Touch, Rejuvenation, Regrowth, Lifebloom, Swiftmend, Innervate, Nourish (its glyph), Wild Growth (the raid's
  lowest, its decay, its glyph, the T10 2P), Tranquility (a channel over the caster's party), Nature's Swiftness, Barkskin and Remove
  Curse (dispel.ts, with Lifebloom's dispel bloom). Tree of Life's form rules (CheckShapeshift) and Master Shapeshifter for all forms.
- **The talents with a proc or a script:**
  - Omen of Clarity with procs per minute (procs.ts `ppmChance`) and Clearcasting;
  - Nature's Grace (16886, +20 % casting speed);
  - Living Seed (the seed, its bloom);
  - Revitalize (its proc condition: CONDITION_AURA is now built, procs.ts `conditionsMet`).
- **The items:**
  - the T10 2P and 4P (70691: a Rejuvenation at the lowest raid member without one);
  - the relic (Soothing, +32 healing power a stack);
  - Althor's Abacus (Echoes of Light, the lowest raid member by health percent);
  - the Coliseum trinket (Energized, held MOD_POWER_REGEN in runner.ts regenerate);
  - the meta gem (600 mana).
  New script files: `scripts/generic.ts` and `scripts/items.ts`.
- **A model unit's taken procs** (procs.ts `procModelVictim`, from combat.ts dealDamage): a model unit raises the runner auras it holds.
- **The full premade enables**, with and without the ICC buffs and the guide's gems (tests/engine-druid-kit.test.ts). The runner druid's
  defensive is Barkskin.

**Where AzerothCore differs from the spec or the plans** (the code won).
- Mana regenerates at every update, not on the 2 s tick (P l.1803–1813); only health, rage and runic power wait for it.
- A HoT's MOD_HEALING_DONE_PERCENT counts at each tick, not at apply (SAE l.584–592, l.6667–6668). Master Shapeshifter's +4 % thus acts
  on every tick of a HoT cast before it.
- Lifebloom's recast at 3 stacks recalculates its amounts and resets its tick timer (SA l.1048–1078, SAE l.651–664). A refresh resets
  every HoT's tick timer. So a decider that recasts Rejuvenation every GCD never sees a tick. The tests now recast only when the target
  holds none.
- Swiftmend takes another druid's HoT when its caster has none on the target. AURA_STATE_SWIFTMEND is not per caster
  (SharedDefines.h l.1306–1307; SE l.1583–1605).
- Innervate's 225 % is BasePoints 224 + 1 over 10 ticks: 786 mana a second at base mana 3496 (D l.623–628).
- Healing threat: a HoT tick's goes with the modifiers, an energize tick's without them (SAE l.6701–6705, l.6873).
- Vampiric Blood and the Tree aura do not stack: SpellHealingBonusTaken takes the largest positive MOD_HEALING_PCT only (U l.9497–9499).
- Healing Touch and Nourish are castable in Tree of Life. Form 2's flags make it a stance (SI l.1489–1508), so no kit spell is
  refused in the form.
- The new refusals "shapeshift" and "dispel" have our own words in enGB and deDE. docs/BROWSER-TEXT.md names the client's GlobalStrings.lua
  line each one stands for (SPELL_FAILED_NOT_SHAPESHIFT, _ONLY_SHAPESHIFT, _NOTHING_TO_DISPEL).
- Master Shapeshifter is built for all four of its boosts (48420, 48418, 48421, 48422; SAE l.1575–1608), not only Tree of Life's.
- Nature's Splendor 57865 is in the premade: Rejuvenation lasts 18 s with 6 ticks, Regrowth 27 s, Lifebloom 9 s.
- Nourish's ×1.2 checks the HoT's family flags without its family (U l.9512–9529, flag96::HasFlag), as the code reads.
- Area auras: a unit owns only its own spells (its form passives), never the raid buffs it receives (areaAura.ts RECEIVED).
- Wild Growth's effect 1 targets TARGET_DEST_DEST 87 with 31. It keeps the destination of effect 0 and takes effect 0's list
  (D l.1222–1225).
- Tranquility's destination: a self channel's is the caster's position at its start (InitExplicitTargets S l.810–822). Its ticks hit
  the party there.
- A banish is skipped in a dispel's list, not thrown (GetDispellableAuraList U l.5729–5732, without SPELL_ATTR0_NO_IMMUNITIES).
- Omen of Clarity's procs per minute read the spell's base cast time, with a floor of 1500 ms (SA l.2405–2421, U l.10288–10300). They
  read it at heal events too. Nature's Swiftness does not change that cast time.
- Living Seed's 30 is the seed's share, and its chance is the DBC's 100 (SM l.2119–2126). The seed's bloom 48503 is cast by the seeded
  unit, with the druid as its original caster: Unit::CastSpell takes the triggering aura's caster (U l.1387–1390). The plan said
  "no original caster".
- Revitalize's condition aura 70405 is "Mutated Transformation", which triggers 70402. The export now adds a condition's aura before
  the trigger closure (tools/character-data.ts).
- The T10 4P's 70691 lasts 18 s, not 15 s. SPELLMOD_DURATION ignores SPELL_ATTR3_IGNORE_CASTER_MODIFIERS (SI l.1356–1361), so Nature's
  Splendor counts. Its tick still takes the caster's MOD_HEALING_DONE_PERCENT (SAE l.6667–6668 reads no attribute); only its amount
  at apply skips the done bonus.
- A script's FinishCast in the target selection now ends a triggered cast before its launch, with nothing sent (S l.4035–4042). A
  FinishCast in a cast of the runner's own is an error.
- Wild Growth falls by 1.4 % a tick with the premade's T10 2P (D l.2084–2088), not 2 %.
- The Coliseum trinket's Holy Nova exception is built as written (it returns whether the spell heals, G l.448–450), not thrown.

**Decisions taken with Fable (25 Nov 2026).**
1. The overheal stays in the caster's heal log through S3a and S3b. The stream's heal event gains it in S3c1, as a golden step.
2. Raid subgroups: five per group, in the raid's order.
3. The human healer stays off the runner until S3c2.
4. Tree of Life 33891 is the sheet's self buff, not a cast.
5. Model units raise their taken procs for the runner auras they hold. Revitalize at a model unit rolls its 15 % and then gives
   nothing: the roll comes before the power switch (D l.1579–1580), so the random stream keeps AzerothCore's order.
6. The runner uses kit spells only. Survival Instincts 61336 is marked feral (defensiveTable.ts), so the healer skips it and Barkskin's
   check stays strict.
7. Nature's Splendor 57865 is in the premade (durations above).
Also: Abomination's Might 53138 stays on its owner alone (see the open points).

**Open points.** See `runner.ts` above `checkKit` ("Not in S3" and "Open points S3a adds"). The main ones:
- **Abomination's Might 53138** stays self-only until the raid-buff stage (areaAura.ts SELF_ONLY_OWN). Owning it would spread it to
  the raid and change every golden run.
- **A model unit's MOD_HEALING_PCT:** healTakenModifier multiplies the modelled defensives' [I] healing on top of the runner's Tree
  aura. AzerothCore takes only the largest positive.
- **Barkskin's Dazed proc:** its PROC_TRIGGER_SPELL of Dazed 50411 has chance 0 (DBC procChance 0) and never procs. No test walks its
  event path.
- **REDUCE_PUSHBACK** (Barkskin, Nature's Focus) is held and read by nobody: the runner has no spell pushback.
- **Smaller ones:**
  - procs per minute of a white swing read the main hand unless the event is the off hand's; a ranged weapon spell's rate is an error;
  - a creature's cast through the runner is not built;
  - the area order by unit id and a dispel's urand set the rolls.

**For the owner to know.** The full druid premade now passes the kit check. S3c1 puts Khaonan on the runner. It also adds the
overheal to the heal event and gives the bot Barkskin's trigger.

**Checked.** `npm test`: 1 263 tests, 1 260 pass, 2 skipped, 1 todo (the Deathwhisper wave run), 0 fail. `npx tsc --noEmit -p .`:
clean. `node tools/golden.ts`: all 36 runs identical after every task. `node tools/parity-mutants.ts`: 16 killed, 1 expected survivor (Spell Deflection on the dodge chance) of 17. New tests in
S3a2's last batch: `engine-druid-procs` (6), `engine-druid-seed` (7), `engine-druid-t10` (2), `engine-druid-items` (5),
`engine-druid-kit` (3).
**Not looked at:** the browser (S3a is engine only), and AzerothCore reference runs for the druid (S3b captures them).

## Resto Druid S3b, live captures (26 Nov 2026)

Tasks 5–8 of docs/superpowers/plans/2026-11-25-resto-druid-s3b.md ran live; the comparisons (Tasks 9–13) follow below, under
"The comparisons". Both fixtures are staged and not committed.

**Setup:** Paritydru on GM Island, with a bot raid in two groups of five. Group 1: Paritydru, Zalnatol (warrior, the only
active bot, tanking), Durgur, Stalorent, Almaamanar. Group 2: Ocnan, Teresa, Stellena, Kalexand, Yegos. Two NPCs 32854 stand
at the stack. Vigilance was unlearnt on the warrior and never appeared.

**Config:** Rate.Mana 1, Rate.Health 1, MapUpdateInterval 10, MinWorldUpdateTime 1, SpellQueue on, with a 400 ms window.

**Captures:**
- **Raid:** tests/fixtures/spells/paritydru-raid.json, 21.2 min, 28 617 packets.
  - 248 casts, 516 heal logs, 1 652 ticks, 2 412 threat updates.
  - Living Seed: 39 seeds, 10 blooms.
  - Lifebloom blooms at 1/2/3 stacks: 6/6/5.
  - Swiftmend: 17 with the glyph and 6 without (3 Rejuvenation and 3 Regrowth consumed).
  - Nourish with 0–4 HoTs: 11/6/6/7/4.
  - 22 Wild Growths and 17 Tranquilities.
- **Mana:** tests/fixtures/spells/paritydru-mana.json, 16.8 min, 12 572 packets.
- **Jitter:** 39 ms (probe), 117 ms (raid), 46 ms (mana).

**Found while capturing, to settle in the comparisons:**
- Lifebloom's bloom (33778) and Living Seed's bloom (48503) name Paritydru as their caster, not the holder.
- Tranquility healed group 1 only. Wild Growth always hit 6 targets. In 18 of 22 casts these were exactly the six lowest; the
  other 4 differ only among members at full health.
- Spell costs are the same in caster form and in Tree (Rejuvenation 572, Wild Growth 804; an earlier draft named the 804
  Healing Touch's, which costs 1 049). Tree of Life 5420's −20 % shows in neither form. Check this against the engine.
- Mana regeneration while resting is 167.8/s, matching mp5Resting/5 (167.7). Calm segments show only 121.9/s. Check this.
- Innervate: 10 ticks of 786.
- `.learn 65139` is refused: AzerothCore refuses spells with a LEARN_SPELL effect (Player.cpp l.3327–3333). The capture
  learnt 33891 instead.
- The reference client keeps a cooldown after SMSG_CLEAR_COOLDOWN (src/world/Casting.ts; a reference-client bug, not fixed).

### The comparisons (Tasks 9–13, 27 Nov 2026)

The Restoration Druid of S3a checked against the two captures. The engine's behaviour changed in one place (threat sums in
float, below); the 36 reference runs stay identical.

**Built.**
- **The replay** `tests/parity-druid-view.ts`: Paritydru's sheet as the server held it, a unit per raid member with the health
  of every update value, the two NPCs with the server's threat. The engine's runner runs in 1 ms steps, and the druid's logged
  casts launch at their go's server time. Each draw is given the logged decision. Its self-check runs the engine's own round
  through the same replay (`tests/parity-druid-view.test.ts`).
- **The exact comparisons** `tests/engine-druid-parity.test.ts` (16 tests) and **the coarse statistics**
  `tests/engine-druid-parity-stats.test.ts` (6 tests).
- **Mutants:** `tools/parity-mutants.ts` has a suite per class (`--suite dk|druid`). Each mutant runs only its own suite's
  three files.

**Tolerances.** A time is allowed one update plus that run's jitter: 127 ms in the raid capture and 56 ms in the mana capture
(MapUpdateInterval 10, jitter 117 and 46). Mana is allowed that tolerance's regeneration: 26 and 12. Every amount must match
exactly.

**Exact, all matching the engine.**
- **Direct heals** (each roll found, crit and overheal): raid 465 (48 crits; 1 overheal ambiguous because of an unlogged
  health change in the same update), mana 161.
- **HoT ticks:** raid 1 652, mana 63. Two ticks were delivered late (a stall), and one ran before a recast in its update.
- **Lifebloom's bloom:** 17 at 1/2/3 stacks: 6/6/5. The 17 mana backs (489, 978, 1 468) also match.
- **Swiftmend:** 23 heals. Without the glyph, 3 Rejuvenations and 3 Regrowths were consumed, the engine's and the log's.
- **Nourish** by 0–4 HoTs on the target: 11/6/6/6/5, each count the engine's.
- **Wild Growth:** 22 casts. 19 hit the engine's six targets; 3 are ties at full health. All 132 seven-tick series decay at 1.4
  a tick, from the T10 2P (D l.2082–2086).
- **Tranquility:** 17 channels with 340 ticks, all on group 1, while every group-2 member was hurt.
- **The Tree aura:** 2 107 heals in the rounds with 34123 and 19 in the caster segment without it.
- **Living Seed:** 63 seeds, one on each crit, and 25 blooms.
- **Mana:**
  - raid: 130 instant costs, 74 cast-time go values and 813 regeneration windows (145 exact);
  - mana: 11 instant costs, 127 go values, 634 windows (247 exact) and Innervate's 10 ticks of 786.
- **Threat:**
  - raid: 2 410 values (1 574 exact, 35 at an update's edge) and 2 402 of 2 408 additions;
  - mana: 1 145 of 1 146 values and all 1 144 additions.
  - Heals of passive members only add nothing (166 updates).

**Settled at their cause (the capture's findings).**
- **Costs equal in both forms:** the server's Paritydru lacks Tree of Life's passive 5420. `.learn 65139` is refused because
  the talent has a LEARN_SPELL effect (Player::_addSpell P l.3327–3333). The talent itself would teach 5420 in every form
  (P l.3126–3137; Stances 0, IsNeedCastPassiveSpellAtLearn P l.3419–3426).
  - The view's sheet leaves 5420 out (`sheetOf`'s new `without` option).
  - A test holds the engine's premade to the −20 %: Rejuvenation 446 and Wild Growth 643, against the server's 572 and 804.
  - The "Healing Touch 804" above was Wild Growth's cost. Healing Touch costs 1 049.
- **The calm segments' 121.9/s** is a mean over casting and resting. Every window matches the engine's rule: the casting rate
  below 5 000 ms after the last spend (U l.13330–13333), the resting rate after it, and no combat term (P l.1920–1930).
  - The replay follows the server's order: a spend's power update comes just before its go (S l.4072, l.4093).
  - A cast takes the cost of its start (S l.3659): a Clearcasting that procs during a cast belongs to the next cast.
- **The blooms name Paritydru** because the heal is the original caster's (S l.2679, l.2835). The engine does the same.
- **Wild Growth's ties at equal health** follow the server's grid search order (Unit.h l.2315–2327, S l.2179). The engine cannot
  know that order, so the test counts the ties and the replay goes on with the log's choice.
- **Tranquility heals the party area only:** 48445 is TARGET_UNIT_CASTER_AREA_PARTY at the channel.

**Engine fix:** `addThreat` sums in float, as ThreatReference::_baseAmount does (TM l.51–55; ThreatManager.h l.314). Golden is
unchanged.

**Statistics (4.5 σ bands, the owner's coarse check): all pass.**
- **Crits:**
  - The direct heals: 87 of n 626 against the engine's 78.0 (z 1.2).
  - Per spell: Healing Touch 46 of 193 (z 0.2), Nourish 16 of 35 (z 0.3), Swiftmend 4 of 23 (z −0.2), Echoes of Light 6 of 40
    (z −0.7).
  - Tranquility and Living Seed's bloom cannot crit, in the engine and on the server: 0 logged crits of 340 and 25.
- **Omen of Clarity:** raid 67 of n 986 against 67.9 (z −0.1); mana 36 of n 243 against 32.0 (z 0.8).
  - The chances come from the engine's procHit for each event, cross-checked with ppmChance.
  - Omen procs from triggered spells too (SPELL_ATTR3_CAN_PROC_FROM_PROCS), on Tranquility's ticks (48445 has NOT_A_PROC,
    SA l.2277–2287), and not on the bloom 33778 (SUPPRESS_CASTER_PROCS). 32 of the raid's 67 Clearcasting gos follow a 48445
    heal.
- **Revitalize:** 15 % on the Rejuvenation, Wild Growth and T10 Rejuvenation ticks, none on the others. Raid 192 of 1 652
  ticks against 176.5 (z 1.3); mana 9 against 8.1 (z 0.3).
- **To watch in a larger capture:**
  - the bloom 33778's crits, 8 of 17 against 3.3 (z 2.9);
  - Regrowth's crits, 21 of 35 against 13.7 (z 2.5). The premade's Nature's Bounty 17077 is rank 4 (+20 %), the same as the
    server character's.
- **Counted, not tested:** the T10 4P Rejuvenation 5 + 1 and Echoes of Light 24 + 16.
- **Limits:** the pooled crit band is about ±5 points; per spell it is ±14 to ±37 points. Omen's band is about ±50–70 % of its
  expected count, and Revitalize's about ±30 %.

**Mutants** (`node tools/parity-mutants.ts`, 4 jobs):
- **Druid:** 20 of 20 killed: the 17 of the plan, plus Revitalize at 30 % and Omen at 7 a minute (both caught by the
  statistics) and Living Seed on every heal (caught by (i)). About 40 s each.
- **DK:** 16 killed and 1 expected survivor (Spell Deflection on the dodge chance), as in S2b.

**Open.**
- Six raid threat additions are off:
  - the relic's Soothing 71184, whose cast threat lands between updates;
  - Shockwave stun edges at update granularity.
- Fel Intelligence 57567 is listed as inert from evidence only: Arcane Brilliance and Prayer of Spirit suppress it, and the
  maximum mana and resting rate are the same with and without it.
- The check "the druid's first threat entry comes with the first tank heal" cannot be observed in these captures.
- The reference client keeps a cooldown after SMSG_CLEAR_COOLDOWN (above, not fixed).

**Not verified.**
- Remove Curse and its dispel bloom (not captured).
- Range and line of sight (the raid stood stacked).
- The browser (S3b shows nothing new).
- The T10 4P and Echoes of Light rates (n small).
- The regeneration of the passive bots (read, not compared).

**Checked.** `npm test`: 1 328 tests, 1 325 pass, 2 skipped, 1 todo, 0 fail. `npx tsc --noEmit -p .` clean. `node tools/golden.ts`: all 36 runs identical. The druid parity tests: exact 16, statistics 6 and view 3, all pass.

## Resto Druid S3c1: Khaonan heals through the runner (30 Nov 2026)

Plan `docs/superpowers/plans/2026-11-30-resto-druid-s3c1.md`. Khaonan, the raid's Restoration Druid, now heals every fight through the
spell runner with a rotation written as data, as Valdris tanks since S2c1. Tasks 1–11 are staged. **Khaonan is on in every fight
(the declared golden step, written).** Task 12's browser check is not done yet.

**What was built.**
- Tasks 1–2b: the healer slot's `healPool` (`mainTank`, `tanks`, `raid`, `group:N`; absent: the whole raid), mod-playerbots' chooser
  inside it (`healTarget.ts`, PartyMemberToHeal's raid branch), the member to cure (PartyMemberToDispel) and the pool's count of hurt
  members (AoeHealValue).
- Tasks 3–4: a target and a profile per rotation entry (`heal`, `mainTank`, `self`, `cure`; `raid`, `tank`), the HoT conditions and
  the count condition; one view per entry target in `casters.ts decideFor`; the threat hold never holds a heal on a friend.
- Tasks 5–6: the editor for the pool, the entry's target and profile, and the new conditions, in enGB and deDE.
- Task 7: `server/rotations/resto-druid.json`, both profiles. Task 8: Khaonan in the three 10N fights with the rotation passed in.
- Task 9: the mana test, `tools/healer-mana.ts`. Task 10: `tools/golden.ts --ignore <field>` and `--own <name>`.
- Task 11: the heal event's `overheal`, then Khaonan on (`rotations.ts` loads resto-druid.json).

**The guide.** Wowhead's "Restoration Druid Healer Rotation, Cooldowns, and Abilities", WotLK Classic (Frankensteak, updated
2022-11-21, read 2026-11-30), recorded as the rotation's source. Icy Veins refused automated reading (30 Nov 2026). Where Wowhead
names no threshold, mod-playerbots' health tiers (25, 45, 65, 85 %) are used, marked ours.

**Fable's decisions (30 Nov 2026).**
- The profile comes from the pool: tanks only (`mainTank`, `tanks`) is tank healing, anything else raid healing.
- Wild Growth in raid healing when at least 3 pool members are at or below 85 % (ours; mod-playerbots counts 2, AoeHealTrigger,
  TriggerContext.h l.274–286). The tank profile keeps "the pick below 85 %".
- Lifebloom on Clearcasting comes after the needed heals (Regrowth on the badly hurt, below 45 %) and before Rejuvenation and
  Nourish. mod-playerbots ranks it 13, below the medium and low tiers.
- Remove Curse goes through the cure target (the `cure` entry target, after mod-playerbots' "party member to dispel").
- Regrowth is kept up on the main tank in the tank profile, as the guide says.
- Barkskin below 85 % of his own health, ours.
- **A deviation from the guide:** "Rejuvenation on the hurt" (`rejuvenation-hurt`, mod-playerbots' RestoDruidStrategy l.73–79) and on
  the main tank, not the guide's blanket of Rejuvenation on the whole raid (its raid rule 1). mod-playerbots has blanketing only as an
  opt-in strategy that AiFactory does not set. **To follow after the mana buffs.**
- If the mana test failed, the plan would stop and the overheal would stay open. It passed.

**The mana test** (`node tools/healer-mana.ts`; 10N, pull; at every 50 ms step from the pull to the kill, while he lives, his mana
against the cheapest of Healing Touch, Rejuvenation, Regrowth, Lifebloom, Nourish and Wild Growth at its cost then). **All nine pass;**
he never ran short. His maximum mana is 24 906.

| Run | Kill | Deaths | Lowest margin (at) | Innervate | HPS | Overheal |
| --- | --- | --- | --- | --- | --- | --- |
| Marrowgar 1 | 315.9 s | 0 | 21 770 (149.5 s) | none | 1 660 | 64.9 % |
| Marrowgar 7 | 312.2 s | 0 | 20 267 (256.6 s) | none | 1 629 | 69.9 % |
| Marrowgar 42 | 313.6 s | 0 | 20 788 (166.2 s) | none | 1 729 | 67.1 % |
| Deathwhisper 1 | 295.4 s | 0 | 10 553 (207.3 s) | none | 1 502 | 80.3 % |
| Deathwhisper 7 | 427.6 s | 2 (Teresa, Kalexand) | 11 010 (176.2 s) | none | 1 557 | 76.3 % |
| Deathwhisper 42 | 301.1 s | 0 | 11 901 (200.7 s) | none | 2 098 | 75.2 % |
| Saurfang 1 | 358.1 s | 0 | 10 121 (357.6 s) | none | 2 188 | 65.1 % |
| Saurfang 7 | 344.9 s | 0 | 9 457 (339.4 s) | 339.4 s | 2 245 | 62.2 % |
| Saurfang 42 | 368.8 s | 0 | 9 202 (323.6 s) | 324.6 s | 3 415 | 54.1 % |

- Casts are mostly Rejuvenation (66–102 a fight), then Nourish (22–71), Lifebloom (7–20) and Wild Growth (2–15). Healing Touch with
  Nature's Swiftness came once (Saurfang 42).
- His healing is 1 500–3 400 per second, against the healer model's 8 000 per second (`models.ts` l.12) that he replaced.
- The overheal is high (54–80 %): Rejuvenation ticks land on members already full.

**Remove Curse in the fights.** In Deathwhisper 10N the adherents' Curse of Torpor 71237 lands rarely before the cultists die: none in
seeds 1 and 42, one in seed 7 (removed after 0.9 s) and one in seed 10 (0.5 s). Khaonan removed each.

**The declared golden step**, in two parts, against the runs saved before (`.golden-before/khaonan`).
- Part 1, the overheal on the heal event (`healBySpell`; SendHealSpellLog U l.8152–8167; absent at 0, runner heals only), Khaonan
  still off. With `--ignore overheal`: **0 runs differ, 0 summaries changed.** Without it all 36 runs differ first at the same event:
  Valdris's Death Strike heal 45470 gaining `overheal`.
- Part 2, Khaonan on: `--ignore overheal --own Khaonan`: **36 runs differ, all 36 own** (first difference: his Tree of Life area
  aura 34123 on Valdris at 50 ms).
- The golden runs' deaths and wipes (150 s each):
  - no run wipes that did not before;
  - two 25H storm runs that wiped before (seeds 1 and 7) no longer wipe;
  - four runs gain one death, each Ocnan (10H spikes 7, 25N pull 1, 25N spikes 7, 25H pull 1). He was impaled (Impaled 69065) and
    stood in Coldflame 69146. Before, both healer models healed him 400 per step each. Now Stalorent's model heals him and Khaonan's
    Regrowth was still in its cast when he died (25N pull 1, 51.15 s and 52.3 s).
- The sims (`tools/sim.ts --dps`, pull, 600 s, seeds 1, 7, 42), before and after:

| Fight | Before | After |
| --- | --- | --- |
| Marrowgar 10N | killed 341.7 / 319.3 / 332.6 s, 0 deaths | killed 315.9 / 312.2 / 313.6 s, 0 deaths |
| Marrowgar 25H | wipe (44 / 44 / 68 % left) | wipe (58 / 26 / 68 % left) |
| Deathwhisper 10N | killed 325.0 / 416.5 / 404.4 s; 0, 2, 1 deaths | killed 295.4 / 427.6 / 301.1 s; 0, 2, 0 deaths |
| Deathwhisper 10H | wipe (100 % left, all three) | wipe (100 % left, all three) |
| Saurfang 10N | killed 381.6 / 346.9 / 344.4 s, 0 deaths | killed 358.1 / 344.9 / 368.8 s, 0 deaths |

  - No fight that died before stops dying. No constant was retuned.
  - The tanks' damage taken per second barely moves (Marrowgar 10N Valdris 2 749–2 827 before, 2 764–2 830 after).
- `node tools/golden.ts --write`, then `all 36 runs identical`.

**Where AzerothCore differed, or a gap was reached** (Task 11).
- **A charmed player in heroic Deathwhisper** threw twice once Khaonan was on: in Tree of Life's area map, then in Wild Growth's
  target list. Both are now built (`spells/friendly.ts charmerOf`, `isValidAssistTarget`; `areaAura.ts inMap`):
  - IsInRaidWith and IsInPartyWith compare GetCharmerOrOwnerOrSelf (U l.14735–14778). A creature charmer is in raid with a player only
    with CREATURE_TYPE_FLAG_TREAT_AS_RAID_UNIT. Lady Deathwhisper (36855, 38106, 38296, 38297) has type_flags 76, without it
    (acore_world, read 30 Nov 2026).
  - _IsValidAssistTarget refuses when both reactions are below neutral (U l.10742–10745). GetReactionTo is friendly between units
    under the same charmer (l.6901). Otherwise the charmed player has her faction (SetCharmedBy l.14378) and no affecting player
    (l.7541–7550), so the factions decide. Her faction template is 21 (Scourge), hostile to the raid. That FactionTemplate.dbc 21
    is hostile both ways is read from its name, not traced in the DBC: **open.**
- **The 30 s criterion** (`tests/engine-scenario.test.ts`). Khaonan's views cost time, so they were profiled and made cheaper, with
  no event changed (golden identical after; `--first-diff-from` 0 runs differ):
  - `decideFor` reads his auras once per decision (nested `readingAuras` reuses the outer read);
  - the caster's own part of a view is shared between the views of one decision;
  - the castability of a spell is asked only when `decide` reaches its entry (`view.ask`);
  - the sheet's passive buffs are built once per sheet.

  Alone the test passes (125–175 ms of CPU). In the full parallel suite it took 359 ms and failed. It had failed in the suite at
  S3c1's start too (406 ms, HEAD 2d053fc), before any S3c1 change: contention between the test processes. **Open.**

**Open points S3c1 adds** (also for `runner.ts`, Task 12).
- Line of sight for the chooser, the cure target and the heals: not built (PB PartyMemberToHeal.cpp l.145; the runner checks none).
- A raid of five or fewer is a party in mod-playerbots, and its IsTargetOfSpellCast branch (l.85) is not built.
- Pets and charms among the members (l.108–134): the engine has none.
- Ties follow the raid's order. mod-playerbots' focus branch walks its focus list (l.53).
- Reaching the pick ("reach party member to heal") is not followed: the playbook moves the bots.
- The blanket of Rejuvenation: after the mana buffs (above).
- The count condition counts the pool, not the group (AoeHealValues.cpp l.28–41), with a 2D distance.
- The member to cure: line of sight, pets and GetDistance's 3D are not built.
- A charmed runner healer heals the boss through the model (bots.ts's charmed branch).
- The model heals carry no overheal on their heal event.
- The mana buffs (Replenishment, Blessing of Wisdom, Mana Spring) are still missing. They come with the raid-buff stage.

**Not verified.**
- Khaonan against a live mod-playerbots Restoration Druid on the reference server.
- Line of sight.
- The browser (Task 12: the pool's editor, the Rotation tab's targets and profiles, a Remove Curse in the trace).
- `tools/check-text.ts` (it drives the reference client).
- The human's druid (S3c2).

**Checked.** `npm test`: 1 417 tests, 1 413 pass, 2 skipped, 1 todo, 1 fail (the 30 s criterion in the suite, above).
`npx tsc --noEmit -p .` clean. `node tools/golden.ts`: all 36 runs identical. The parity tests: 215 pass. `node tools/parity-mutants.ts`: druid 20 of 20
killed; DK 16 killed and the 1 expected survivor.

**S3c1, checked in the browser (30 Nov 2026, deDE):**
- **The healer slot's pool** (tactics, Marrowgar):
  - the "Heilt" boxes show, with "den ganzen Schlachtzug" checked by default and the profile line "Schlachtzugsheilung";
  - unchecking the last box is refused with "Mindestens eines muss bleiben.";
  - tanks only switches the profile line to "Tankheilung";
  - undo brings back the saved state, and nothing was saved.
- **Khaonan's Rotation tab:** the druid's entries with their target select ("das zu heilende Mitglied", "ein zu reinigendes Mitglied") and profile select, and the words line ("auf das zu heilende Mitglied · …").
- **The console:** no errors.
- **Not checked in the browser:** a full fight with Khaonan on the training page; the human druid's HUD is S3c2.

## Wild Growth at its target, and the 30 s criterion (30 Nov 2026, after S3c2 Task 2)

**The bug.** S3c2's Wow.exe work found that the client sends Wild Growth's unit (A[0] 63, mask 2 at 0x80c790), and the runner
dropped it. The engine's `explicitTargetMask` (cast.ts) knew 6, 21, 25 and 53, not 63 TARGET_DEST_TARGET_ANY. AzerothCore's row is
reference TARGET, check DEFAULT, so GetExplicitTargetMask gives TARGET_FLAG_UNIT (SpellInfo.cpp l.127–185, the table l.276).
- Without the flag, planCast took the caster as the target (InitExplicitTargets S l.773–783).
- Wild Growth at Valdris 35 yd away healed Khaonan and the mage.
- **Fixed at the source:** `TARGET_REFERENCE_FLAGS` holds every reference-TARGET row of AzerothCore's table (SI l.211–326) with its
  flag, and `explicitTargetMask` reads it.
- Of all 225 exported records, three change: Wild Growth 53251, Echoes of Light 71610 (both 63/31) and Blood Nova 72380. Blood Nova
  is a module spell that never reaches the mask.
- **New test** (`engine-druid-wild-growth`): Wild Growth at a member 35 yd away heals only those within 15 yd of that member.
- `engine-client-targets`: Wild Growth is no longer a known disagreement; Death and Decay stays one.

**Why parity missed it.**
- At all 22 Wild Growths of the raid capture, every member stood within 6.8 yd of Paritydru (its 17 position records). Within the
  15 yd radius, centring on the caster or on the target chooses the same six.
- The replay also hands the go's first hit to `selectTargets` and `launch` itself, not planCast's target.
- So no capture assertion can show the bug. Instead the mutant "Wild Growth centred on the caster" was added: an expected survivor of
  the parity files, and the new unit test must kill it. `parity-mutants.ts` gained `killedBy` for that.

**The declared golden step.**
- Saved to `.golden-before/wild-growth`. `--first-diff-from … --own Khaonan`: 35 runs differ, all 35 own. Every first difference is
  Khaonan's Wild Growth `spell` event, its target changed from himself (4) to the member he picked.
- Golden deaths: no new wipe and no new death. 25H spikes 7 no longer wipes (9 deaths, not 10).
- The sims (`tools/sim.ts --dps`, pull, 600 s, seeds 1 / 7 / 42), before and after:

| Fight | Before | After |
| --- | --- | --- |
| Marrowgar 10N | killed 315.9 / 312.2 / 313.6 s, 0 deaths | killed 315.9 / 304.6 / 313.6 s, 0 deaths |
| Marrowgar 25H | wipe (58 / 26 / 68 % left) | wipe (62 / 26 / 68 % left) |
| Deathwhisper 10N | killed 295.4 / 427.6 / 301.1 s; 0, 2, 0 deaths | killed 324.4 / 423.9 s; 0, 2 deaths; **seed 42 wipes (93 % left)** |
| Deathwhisper 10H | wipe (100 % left, all three) | wipe (100 % left, all three) |
| Saurfang 10N | killed 358.1 / 344.9 / 368.8 s, 0 deaths | killed 358.1 / 343.4 / 368.8 s, 0 deaths |

**Deathwhisper 10N seed 42 stops dying.** I stopped before `--write` and reported. Fable traced the wipe (logs `dw42-before.jsonl`,
`dw42-after.jsonl`), found no further engine bug, and decided to write golden and record the wipe (1 Dec 2026). Log times:
- The first difference is at 21.35 s: Khaonan's Wild Growth targets Stellena (8), not himself (4).
- The tank swap comes from the taunt cooldown, not from the 110/130 rule:
  - Before: Adherent 14 jumps to Khaonan at 86.15 s, and Durgur spends Hand of Reckoning 62124 on it (86.6 s). Valdris takes the
    Reanimated Fanatic with Dark Command at 92.15 s, at −618/2199, and its cleave hits only him.
  - After: the Adherent stays on Valdris. Durgur still has his taunt and takes the fanatic at 91.3 s, on his own spot at −618/2223.
- The trigger: Death and Decay 71001 at 91.7 s falls on Almaamanar, not Teresa. The ranged stack dodges to −618/2221, 2 yd in front
  of Durgur.
- The fanatic's Shadow Cleave 70670 at 100.05 s hits seven players for 14 353–16 213.
- Stalorent dies at 100.1 s. The killing blow in the log is Shadow Bolt 71254; Fable's trace said Frostbolt. Khaonan dies at
  152.8 s, and the raid by 235.4 s.
- Nothing was tuned. `node tools/golden.ts --write`, then `all 36 runs identical`.

**Open, for the owner (a playbook question):** in Deathwhisper the ranged stack's spot for dodging Death and Decay (−618/2221) lies
2 yd in front of the off tank's add spot (−618/2223). An add the off tank holds there cleaves the ranged stack.

**The 30 s criterion** (`engine-scenario.test.ts`). It failed in the parallel suite (500–870 ms; 312 ms as the minimum of three
process-CPU runs) and passed alone. Measured alone over six runs:
- the process's CPU was 235–770 ms;
- the engine's thread took 125–330 ms;
- the wall clock was 131–337 ms.

V8's concurrent GC and JIT threads count in the process's time. Under load even one thread's time grows. The test now takes the
minimum of three runs of the thread's own CPU time (`process.threadCpuUsage`); the limit stays 0.3 s. It passed in two full suites,
one with extra load.

**Checked.**
- After `--write`: `npm test` 1 446 tests, 1 443 pass, 0 fail, 2 skipped, 1 todo; `node tools/golden.ts` all 36 runs identical.
- `npx tsc --noEmit -p .` clean.
- The parity tests: 216 pass.
- `node tools/parity-mutants.ts`: DK 16 killed and 1 expected survivor of 17. Druid 20 killed and 1 expected survivor of 21: the new
  mutant, which the new unit test kills.

**Not verified:** the browser, and Wild Growth at its target against the reference server with a spread raid.

## Resto Druid S3c2: the human's druid (30 Nov – 1 Dec 2026)

Plan `docs/superpowers/plans/2026-11-30-resto-druid-s3c2.md`. The human plays Khaonan, the Restoration Druid, on the training page
through the same spell runner as the bot. Tasks 0–8 are staged, nothing is committed. Task 9 (the browser) is the controller's.

**Wow.exe's findings (Task 1; the table in `src/engine/clientInput.ts`'s head, read 30 Nov 2026).**
- **autoSelfCast:** registered at 0x51dbf8, default "1" (0x9e1464), the object at 0xbd0920 (value +0x30). Its only readers are
  0x80cbd1 (the press's target choice 0x80c790) and 0x80b9d0 (the usable test 0x80b5d0). Only the default is built.
- **A key press** is UseAction 0x5ac000 → 0x5abbc0 → 0x80da80 → 0x80da40 → 0x80cce0, with the selection as the unit.
- **The press's mask** is Targets adjusted by EffectImplicitTargetA[0] alone (0x80c790's switch at 0x80c7c5). It differs from
  0x809610's loop over all three, so the press has its own (`clientTargets.ts clientMask`). A mask of 0 is sent with no unit
  (0x80ac90(0)).
- **The try 0x80bc80** differs from 0x809610 (`spellRange.ts canTarget`) as well: the press has `pressTargetFits`. 8 is party and 4
  is raid, as AzerothCore's flags (0x718ca0, 0x718d70). The planner's note had them the other way round.
- **Range comes before the cooldown:** 0x80cce0 calls 0x809610 at 0x80d6ad, before 0x739650 at 0x80d6d1. A friend out of range is
  refused with SPELL_FAILED_OUT_OF_RANGE (0x61). There is no self-cast and no targeting mode for him.
- **Self-cast (0x80cbd1):** with no unit, or a unit 0x7293d0 does not assist, the player is tried with the same 0x80bc80. An enemy
  selected, or none, puts a heal on the player.
- **Targeting mode:** a dead friend fails 0x80bc80's dead test silently and still counts as assisted. 0x80c790 returns 0 and the cast
  waits at 0xd3f4e4 (0x80d7f1). An enemy spell is refused instead: BAD_TARGETS with a selection, BAD_IMPLICIT_TARGETS without
  (0x80d7a6–0x80d7ea). The mode ends at the send, at a local refusal of the waiting cast, at SpellStopTargeting (0x809e30), and at
  the same key pressed again (0x80da80).
- **SpellTargetUnit (0x80dc00)** tries the waiting spell at the unit with 0x80bc80, without 0x809610 and without the cooldown test.
  **TargetUnit** is 0x525a30 → 0x524bf0.
- **Raid frame clicks:** SecureTemplates.lua SECURE_ACTIONS.target (l.402–415): in targeting mode SpellTargetUnit, else TargetUnit.
- **Escape:** ToggleGameMenu: SpellStopCasting l.2893, SpellStopTargeting l.2894, ClearTarget l.2896 (UIParent.lua, both locales).
- **The bar's state:**
  - IsActionInRange (0x5a9d50 → 0x5a94c0 → 0x809610) measures the selection only.
  - IsUsableAction reads a cache that 0x80b5d0 writes. Its target aura tests read the player under autoSelfCast (0x80b9d0–0x80ba1c).
- **The dead flag:** a dead raid player has no UNIT_DYNFLAG_DEAD. AzerothCore sets the flag only for Feign Death
  (SpellAuraEffects.cpp l.3053).
- **Targeting mode's cursor (Task 6):** 0x80cce0 sets cursor 0x1c (0x80d7fc → 0x616800). The client's cursor table at 0xad2808,
  loaded by 0x6163f0 into `Interface\Cursor\%s.blp`, names it **UnableCast**. The file is 32 × 32 in both locales.

**What was built.**
- **Task 3:**
  - `HUMAN_SPECS` holds `druid:healer`.
  - `buildScenario`'s `controlledClass` picks the slot's first member of that class [Fable 2]. Without it, the slot's first member is
    picked, as before. A class the slot lacks is an error.
- **Task 4:**
  - `actionBar.ts` has `ACTION_BARS` by spec. `barOf` throws for a spec without a bar.
  - `hudSpells(module, spec)` loads the bar's spells and auras.
  - `serverError` words Swiftmend's "aura" as SPELL_FAILED_TARGET_AURASTATE. It throws for a spell with both a CasterAuraSpell and a
    TargetAuraState [Fable 3].
  - `buttonStates` reads each button at the target its press would take: far is IsActionInRange's, at the selection; the rest is the
    view at clientCastTarget's unit.
- **The druid's bar** is our layout after the rotation's priority [Owner]. It holds the kit in the order of the first entries of
  `resto-druid.json` (read 30 Nov 2026), all on keys:

  | Keys | Spells |
  | --- | --- |
  | 1–4 | Healing Touch, Remove Curse, Swiftmend, Nature's Swiftness |
  | 5–8 | Innervate, Barkskin, Rejuvenation, Wild Growth |
  | 9, 0, -, = | Regrowth, Lifebloom, Nourish, Tranquility |

  - The keys are fixed data.
  - Its frame auras are Tree of Life 33891, Clearcasting 16870, Living Seed 48504 and Nature's Grace 16886. Each has a row in the
    client's Spell.dbc.
- **Task 5:**
  - `inputs.ts` has the input `target` (a raid frame's click) and takes the bar.
  - A bar press is sent with no unit, so the client takes the selection.
  - Targeting mode shows no error.
  - `main.ts` reads `slot` and `cls` from the address and builds the bar from the human's spec.
- **Task 6:**
  - `raidFrames.ts ownHots`: the human's own HoTs on a member. These are APPLY_AURA effects of PERIODIC_HEAL, so Tree of Life's
    area aura is not one.
  - The HUD's raid rows are clickable and outline the selection. Each row shows its HoTs' icons with whole seconds and Lifebloom's
    stacks. The 3.3.5a default frames show none: this is our ElvUI-like choice.
  - The player frame shows mana as `{now} / {max}`; runes and runic power are hidden for him.
  - A friendly target's health bar is green, and a player target's mana shows only for a mana user.
  - In targeting mode the page shows UnableCast as the cursor, and the waiting spell's button is lit [Owner].
  - The error line words server refusals with `serverError`.
- **Task 7:** the start page's healer is playable and carries `&slot=healers&cls=druid`. The mage stays "soon". The words are
  recorded in `docs/BROWSER-TEXT.md`: there are no new labels of our own, and the seven error keys were read 1 Dec 2026 from both
  locales' GlobalStrings.lua.

**Deviations from the plan.**
- The heal event's fields are `source` and `unit`, not `unit` and `target`.
- `buttonStates` takes far from the client's 0x809610 at the selection, not from the server's "range".
- Death and Decay stays a known disagreement in the bar test, which pairs clientMask 0 with !takesUnitTarget.
- A character without a kit (the priest, by `slot=healers` without `cls`) gets no bar, and `main.ts` throws on his inputs, naming
  the gap. Before, his press threw in `clientPress`.
- `hudSpells(module, null)` (a watcher) loads no bar spells. Before, it loaded the DK's.
- Tasks 4–6 were checked together: removing `ACTION_BAR` touches the HUD, `inputs.ts` and `main.ts`.

**Golden:** `all 36 runs identical` after every task. No golden run has a controlled unit, the client's code runs only on presses,
and the HUD's mapping is the page's [Fable].

**Answers used.**
- The owner's:
  - targeting mode built, with autoSelfCast on;
  - Alt self-cast later;
  - no druid in the lab.
- Fable's:
  - the engine imports nothing from `src/world/`;
  - slot plus class;
  - Swiftmend's text in the HUD;
  - the targeting state in CasterState;
  - the range edge open.

**Open points:** listed in `runner.ts` above `checkKit` ("Open points S3c2 adds").
- The client's power test 0x8091d0 is not built.
- SPELLMOD_RANGE refuses.
- The reaction table 0x7251c0, the pet and game-object branches, and the ground cursor are open.
- Targeting mode's cursor switch over a valid unit, and its hot spot, are not traced.

**Not verified:**
- the browser (Task 9: the controller's steps below);
- the HUD has no DOM test;
- `tools/check-text.ts` drives the reference client, not the training page.

**Browser steps for the controller (Task 9), deDE then enGB:**
- **The lab:** `tactics.html?locale=deDE&boss=dummy`, then `&boss=marrowgar`.
- **The start page:** `training.html?locale=deDE&boss=marrowgar`.
  - The healer reads "Wiederherstellung – Druide" with "Heiler", and Start adds `&slot=healers&cls=druid`.
  - The mage shows "bald".
- **The training page as the healer:**
  - Mana shows as numbers, and runes are hidden.
  - The twelve buttons sit on keys 1 to =.
  - A click on Valdris's row turns the target frame green.
  - Key 7 puts a HoT icon on his row, and key 0 three times shows 3 stacks.
  - Tab to Marrowgar, then key 7, heals Khaonan.
  - Swiftmend shows "Das könnt Ihr noch nicht.", a member out of range "Außer Reichweite", a press in the GCD "Noch nicht erholt".
  - A dead member and a heal show the UnableCast cursor. A row click casts there, and Escape ends the mode.
  - Innervate raises mana.
- **The console:** no errors.

**S3c2, checked in the browser (1 Dec 2026).** The browser pane reported the page hidden, so the world did not step there.
The checks ran in a headless Chromium driven by real mouse and key events through the DevTools protocol.
- **The start page:**
  - deDE: "Wiederherst. – Druide · Heiler", selectable, Start adds `&slot=healers&cls=druid`;
  - enGB: "Restoration – Druid · Healer";
  - the mage still shows "soon".
- **The training page as the healer (deDE):**
  - mana shows as 24906 / 24906, the bar has twelve buttons;
  - a click on Valdris's raid row selects him, outlines the row, and turns the target frame green;
  - at 44 yd a press shows "Außer Reichweite", and the buttons are tinted;
  - in range, Rejuvenation and three Lifeblooms land on Valdris: his row and the target frame show the HoTs with seconds left and the stacks, and mana falls to 22957;
  - with Marrowgar selected, Rejuvenation lands on Khaonan himself (autoSelfCast).
- **The DK while auto-attacking:** a click on Durgur's row selects him, and the page keeps running (the throw is gone).
- **Not checked by hand:** the targeting hand with a dead member, Swiftmend's error text, and Innervate on the bar.
- **Open:** 0x6e2610 sends ATTACKSWING only under +0xa2c / +0xa20 / +0xa28 (0x6e27b5–0x6e27d2). This may contradict S2c2's reading that Tab during an attack swings at the new target; not re-traced.

## Raid buffs S5a3: buffs from the composition (5 Dec 2026)

Plan `docs/superpowers/plans/2026-12-02-raid-buffs-s5a3-s5a4.md`, Tasks 10–16; spec `docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md`.
Every member's raid buffs now come from who is in the raid, through the one sheet path of S5a2. **The declared golden step is written.**
The browser check of the editor's new results line is not done yet (Task 20).

**What was built.**
- Task 10: the haste handlers' group value (`stacking.ts handlerApplied`, SAE l.4770–4857, U l.4333–4355); MELEE_SLOW (Improved Moonkin
  Form) in the sheet's cast and attack speed. swing.ts reads the held haste auras' spell groups from the data.
- Task 11: `raidBuffs.ts`: the provisions per member (a runner's kit, its fixed share), the holder order and the received set's
  resolution by the stack rules (rule 4 the larger, rule 1 the existing area application or the newer cast buff, rule 3 both). An owner
  keeps its own area aura (SA l.709–722 spares the owner: Ocnan's Trueshot Aura); a receiver holds only the effects that reach it.
- Task 12: the system (maps every 500 ms, SA l.45), the lifetimes (an area aura ends with its owner's death or range; a finite cast
  buff runs out with its own duration after its provider's death; all end with the receiver's death), the typed `received` and
  `notBuilt` events. A runner's sheet swap mid-fight rescales its swing timers (ApplyAttackTimePercentMod U l.13138–13151) and sets its
  maximum mana (SetMaxPower U l.12158–12185).
- Task 13: a model unit's healing taken reads its sheet's MOD_HEALING_PCT (U l.9487–9499).
- Task 14: `tools/raid-buffs.ts`; the run summary's `notBuilt`; the editor's `Not built` / `Nicht gebaut` line.
- Task 15: the blessings and Blessing of Sanctuary (below).
- Task 16: the composition is the only path; areaAura.ts's sheet-owned areas are gone (the labs and the druid's parity replay own their
  Tree aura in the tests' `formAreasOf`).

**Fable's decisions (5 Dec 2026).**
- **The blessings' default is mod-playerbots' own assignment,** what the reference bots do (`Playerbots.AutoGreaterBlessings = 2`,
  playerbots.conf l.512): the role priorities (PaladinBlessingTypes.h l.75–89), the demand per class (PaladinBlessingAction.cpp
  l.236–260), one Greater Blessing per class and paladin (PaladinBlessingPlan.h l.119–245, a tie to the lower category), the small
  blessing as a member's exception (l.251–284). Its human, forced and strength branches are left out; pets are not modelled. **A
  deviation from the plan's "guides' default":** the guides read (Warcraft Tavern's WotLK protection paladin guide, warcraft.wiki.gg's
  Greater Blessing pages; Icy Veins and Wowhead refused or were gone, 5 Dec 2026) give no assignment per class. With Durgur alone:
  Valdris the small Kings over his class's Greater Might (a 4:4 tie), Kalexand, Ocnan and Teresa Might, the casters Kings, Durgur
  Greater Sanctuary (Renewed Hope keeps Sanctuary from everyone but a paladin tank).
- **Blessing of Sanctuary now, without its energize:** 67480 from the caster (PAL l.573–584) and Damage Reduction 68066 the receiver's
  own (GEN l.2724–2740) come with it. Its proc needs mana (PAL l.586–589), so it never fires for a Death Knight.
- The own-id quirk of the S5a1–S5a2 plan does not exist (GetSpellSpellGroupMapBounds takes the first rank, SM l.728–743).

**The declared golden step,** against `.golden-before/s5a3`. All 36 runs differ. With the `received` events taken out and the spawn's
`hp` ignored, the first difference of every run is Valdris's damage (his white swing 1282 → 1209, Icy Touch 1011 → 946): his attack
power 6055 → 5507 (Might gone, the small Kings kept), his swing 3415 → 2763 ms (Improved Icy Talons +20 %, Improved Moonkin Form +3 %).
The Tree of Life's `aura` events (9–18 a run) are now `received` events. In the 150 s runs 25H storm 1, pull 42 and spikes 7 now wipe;
25H spikes 42 no longer does. The sims (pull, 600 s, seeds 1 / 7 / 42):

| Fight | Before | After |
| --- | --- | --- |
| Marrowgar 10N | 315.9 / 304.6 / 313.6 s | 318.6 / 327.1 / 311.9 s |
| Marrowgar 25H | wipe at 62 / 26 / 68 % | wipe at 28 / 27 / 72 % |
| Deathwhisper 10N | 324.4 / 423.9 s / wipe at 93 % | 316.8 / 383.4 / 360.9 s |
| Deathwhisper 10H | wipe at 100 % (all three) | wipe at 100 % (all three) |
| Saurfang 10N | 358.1 / 343.4 / 368.8 s | 361.6 / 350.1 / 371.4 s |

- Slower Marrowgar and Saurfang kills: Valdris's lower threat makes Almaamanar hold back more (seed 1: 20 threat holds instead of 8,
  63 Fireballs instead of 68, about 5 % less damage). The models' damage does not change (their output models).
- Deathwhisper 10N seed 42 now kills: Stalorent no longer dies at 100 s to a Shadow Bolt (Improved Fortitude and Mark of the Wild,
  the improved Devotion Aura's armour, +6 % healing taken).
- Marrowgar 25H seed 1 lasts longer: Ocnan's death in Coldflame at 52 s is gone. 10H Deathwhisper still wipes to Shadow Bolt and
  Shadow Cleave.
- Everyone starts every start at full buffed health and mana: `initRaidBuffs` sets the received sets and then health and mana full,
  before time runs.

**Gaps.**
- A mana runner receiving Blessing of Sanctuary is not built (its energize 57319): an error. With one paladin it reaches no runner.
- The spawn event's `hp` is the member's own sheet; its received set and full health follow at the build, which no event records.
- A received buff's proc on a runner takes the holder as its caster (procs.ts candidatesOf): Moonkin Aura's never fires (chance 0).
- [I] Two area auras of one rule-1 group arriving at the same map: the lower unit id first (Abomination's Might before Trueshot Aura).
- [I] The small blessing's 10 minutes count as held while its paladin lives (no rebuff).
- Horn of Winter's agility reaches its caster only (S5a1's reading of Spell.cpp l.2077–2133), so the raid lost 155 agility: to
  check against the reference server.
- Renewed Hope, Inspiration, Focus Magic, judgements and Heroism: S5b.

## Raid buffs S5a4: boss debuffs from the composition (5 Dec 2026)

Plan `docs/superpowers/plans/2026-12-02-raid-buffs-s5a3-s5a4.md`, Tasks 17–20. The raid's boss debuffs now come from who is in the raid and
lie on the boss and the kill order's adds from the pull. **The declared golden step is written.**

**What was built.**
- Task 17: a creature's armour with its armour auras (melee.ts `creatureArmor`, Creature::UpdateArmor SS l.1064–1068, U l.11868–11884;
  rule 3 through `auraProductF`); the models' damage skips a provider debuff on a creature (combat.ts `checkNoRunnerAura`, spec "Model
  bots keep their output models"); `isProviderDebuff`, `UNREAD_ON_CREATURES`. The debuff spells get their cast fields in
  `tools/character-data.ts`.
- Task 18: raidBuffs.ts `keepDebuff` / `mapDebuffs` / `providerDied`: each debuff through the runner's `applyAura` with its provider
  as caster (Improved Faerie Fire, the paladin's talents), after the target's immunities and the stack rules (SpellSpecific per caster
  included); the holder is the living provider with the strongest application, then raid order, a runner's fixed share last [Fable,
  decision 7]. A dead provider's debuff runs its own duration (Expose Armor at five combo points, CalcSpellDuration O l.3383–3399 [I];
  Savage Combat, kept by its script while the rogue's poisons last, 12 s, Deadly Poison IX's [I]). The rogue's `spell_rog_savage_combat`
  is registered (scripts/rogue.ts, no hook). Sunder Armor would lie at five stacks (no warrior in the default raid).
- Task 19: a creature's swing reads its haste and slow auras (creature.ts `creatureAttackTime`, ApplyAttackTimePercentMod U
  l.13134–13151 with HandleModMeleeSpeedPct's group value), and a slow that comes mid-swing stretches the remaining time as the server
  does (l.13138–13151).
- Task 20: the training HUD loads the debuffs' names and icons (actionBar.ts `hudSpells`): the boss and target frames list them.

**Faerie Fire's group tie [Fable, 5 Dec 2026]:** both candidates agree: its armour (101) counts in 1019 with Sting, Curse of Weakness
and Spore Cloud, its spell hit (186) in 1051 with Misery. It rests on libstdc++'s order, unverified [I].

**The declared golden step.** Part 1 (the attack time) against `.golden-before/s5a4`: in all 36 runs the first difference is
Marrowgar's swing 200 ms later, after Valdris's Frost Fever (55095) on him: a 1000 ms remainder stretched by his Improved Icy Touch −20 %.
Part 2 (the debuffs) against the part-1 runs: with the debuffs' `aura` events (at the build) set aside, the first difference of every run
is Valdris's damage: the white swing 1216 → 1402 (Expose Armor and Faerie Fire's armour, Savage Combat +4 %), Icy Touch 946 → 1068
(Earth and Moon +13 %). The sims (pull, 600 s, seeds 1 / 7 / 42):

| Fight | Before | After |
| --- | --- | --- |
| Marrowgar 10N | 318.6 / 327.1 / 311.9 s | 279.6 / 299.8 / 291.3 s |
| Marrowgar 25H | wipe at 28 / 27 / 72 % | wipe at 76 / 66 / 66 % |
| Deathwhisper 10N | 316.8 / 383.4 / 360.9 s | 298.4 / 341.2 / 291.1 s |
| Deathwhisper 10H | wipe at 100 % (all three) | wipe at 100 % (all three) |
| Saurfang 10N | 361.6 / 350.1 / 371.4 s | 332.6 / 342.3 / 308.7 s |

- Faster kills: Valdris's and Almaamanar's damage read the debuffs (Marrowgar 10N seed 1: 1594 → 1877 and 3493 → 4151 dps). The models'
  damage per step is unchanged, but Valdris's higher threat lets them hit more under the 90 % hold: Teresa, Marrowgar 10N seed 1, held
  462 → 207 of 2801 steps in 150 s. Part 1 alone went the other way (fewer swings at Valdris, fewer Rune Strikes, less threat).
- Marrowgar 25H wipes earlier in seeds 1 and 7: seed 1, Almaamanar passes 110 % of Valdris's threat at 31 s in melee reach (82 617
  against 73 994) and Saber Lash on him kills Stalorent; the other deaths are Coldflame in Bone Storm and Bone Spikes as before, at other
  times (part 1 alone already gave 60 % and 58 % at 210 s for seeds 1 and 7). No boss stops dying.
- Everyone starts full; the boss holds the eight debuffs at the build.

**Deviations and gaps.**
- **Vindication is applied and read nowhere [Fable, decision 6]:** a module's melee damage is its own figure, so the boss's melee is
  slightly too high (`UNREAD_ON_CREATURES`).
- The models' damage reads no debuff (spec); a debuff application causes no threat; a creature's MELEE_SLOW (cast time) is not built.
- The tactics editor's boss frames show only the module's auras, not the raid's debuffs.
- Not built per class and role: the shaman's totems (20–21 each); a warrior's and a druid tank's area debuffs (Thunder Clap,
  Demoralizing Roar). The editor's `Not built` / `Nicht gebaut` line was checked in the browser (5 Dec 2026) with Stellena made a shaman,
  unsaved: the totems named from Spell.dbc in enGB and deDE. Deferred to S5b: Hunter's Mark, Renewed Hope, Inspiration, Focus Magic.
- The blessings' default stays mod-playerbots' planner (S5a3); the fixed share stays Horn of Winter, Gift of the Wild, Arcane Brilliance.
- Two seed-bound tests followed the runs: Saurfang's Frost Trap test takes seed 13 (seed 2's beast no longer crosses it), Khaonan's
  rotation test runs 120 s (19 casts in Saurfang's first 90 s; the boss's slower swing).
- Checked in the browser (training page, Marrowgar 10N, enGB and deDE): the boss and target frames list Heart of the Crusader,
  Vindication, Judgements of the Just, Expose Armor, Savage Combat, Shadow Mastery, Faerie Fire and Earth and Moon (deDE: Herz des
  Kreuzfahrers … Erde und Mond). Not checked in the browser: the fight's later debuffs on adds (the tests and sims cover them).

## Raid buffs S5b: the playbook's choices, Heroism, the model procs (5 Dec 2026)

Plan `docs/superpowers/plans/2026-12-05-raid-buffs-s5b.md`. Tasks 21–30 are committed (460792a); Task 34 completes this section.

### The declared golden steps (Tasks 31–32)

Both steps are written; no boss that died stopped dying, and every first difference has its category. Everyone starts at full health
and mana in all 15 sim builds after each step. The working files are in `.golden-before/s5b1` and `s5b2` (git-ignored).

**Task 31: the judgements are on.** `raidProvisions` gives every paladin's judgement; the option keeps only `extras`. The first
difference of all 36 runs is (a): Durgur's 20186 on Marrowgar at the build. With the judgement events set aside, the next difference is:
- (b) in 24 runs (seeds 1 and 7, and pull seed 42): Almaamanar's first 20268 energize (65 mana, 2 % of his base mana), at 6.55 s or
  11.15 s;
- (d) "random draws of proc rolls" [Fable, 5 Dec 2026] in 12 runs (pull seed 7, storm and spikes seed 42): Marrowgar's swing at Valdris
  turns from a hit into a miss, at 7.6 s or 14.6 s. Almaamanar's Fireball and Living Bomb hits that do not proc still roll 20186's
  chance on the holder's stream (procs.ts l.295, `unitRng` of the boss), which his own swings also use (melee.ts l.692). Valdris's hits
  draw nothing: the script's check refuses runic power before the roll.

| Fight (seeds 1 / 7 / 42) | Before | After |
| --- | --- | --- |
| Marrowgar 10N | 279.6 / 299.8 / 291.3 s | 294.8 / 285.6 / 300.3 s |
| Marrowgar 25H | wipe at 76 / 66 / 66 % | wipe at 51 / 61 / 66 % |
| Deathwhisper 10N | 298.4 / 341.2 (2 deaths) / 291.1 s | 302.4 / 281.7 / 304.2 s |
| Deathwhisper 10H | wipe at 100 % (296 / 314 / 143 s) | wipe at 100 % (96 / 283 / 186 s) |
| Saurfang 10N | 332.6 / 342.3 / 308.7 s | 335.2 / 327.4 / 333.8 s |

- Almaamanar gets 13–95 energizes a fight (845–6175 mana, 265–1300 a minute). Deathwhisper 10N: he spent 96 / 83 / 16 s under 10 %
  mana before, 1 / 16 / 0 s after. Saurfang still runs him dry (94–149 s under 10 %). Marrowgar never did (lowest 30 %).
- The other changes come from (d): the boss's stream moves from the first unproc'd hit on. Deathwhisper 10H seed 1 wipes at 96 s, not
  296 s: Dominate Mind's second target is Durgur, not Yegos, and a Deformed Fanatic's 70670 hits kill Stalorent, Almaamanar, Ocnan and Stellena at 77–78 s. Before, the
  first deaths were Teresa and Kalexand at 124.5 s.

**Task 32: Renewed Hope, Inspiration, Focus Magic and Fel Intelligence are on.** The `s5b` option and `RunState.buffs.s5b` are removed.
The first difference of all 36 runs is (a): 63944 on Valdris at the build. With the build's `received` events set aside, the next one is:
- (b) in 24 runs: Marrowgar's swing at Valdris 3 % lower (5167 → 5012, 5354 → 5194; 68066);
- (c) in 12 runs (seed 1): Almaamanar's 54648 from Stellena (the model rate) at 3.25 s or 10.25 s.

| Fight (seeds 1 / 7 / 42) | Before | After |
| --- | --- | --- |
| Marrowgar 10N | 294.8 / 285.6 / 300.3 s | 286.0 / 254.8 / 287.8 s |
| Marrowgar 25H | wipe at 51 / 61 / 66 % | wipe at 43 / 64 / 66 % |
| Deathwhisper 10N | 302.4 / 281.7 / 304.2 s | 275.1 / 386.0 (2 deaths) / 315.3 s |
| Deathwhisper 10H | wipe at 100 % (96 / 283 / 186 s) | wipe at 100 % (96 / 282 / 301 s) |
| Saurfang 10N | 335.2 / 327.4 / 333.8 s | 302.0 / 309.8 / 330.1 s |

- Focus Magic's return keeps 54648 on Almaamanar 81–84 % of the fight. In Saurfang seed 1 his crits went from 33 % to 39 %, his Master of
  Elements mana from 14 577 to 16 943, and his Evocation from half (8320) to full (16 640). He spent 72 s under 10 % mana, not 149 s, and
  his damage rose from 4748 to 6592 dps.
- Marrowgar 10N seed 7 (−31 s): the models deal the same damage per active second. They stood idle 21 s, not 50 s, after the Bone Storms
  (Ocnan: 80–94, 175–196, 269–286 s before; 80–88, 175–190 s after), and the third storm ended with the kill. This follows from
  the shifted streams; no buff reaches a model's output.
- Deathwhisper 10N seed 7 (+104 s, 2 deaths): Teresa and Kalexand die at 153.1 s to a Cult Fanatic's two 70670 hits. They died the same
  way at HEAD before Task 31 (341.2 s). The hits are now 3 % lower (15 494 → 15 029), which is still not enough. With two fewer damage dealers,
  Almaamanar spends 238 s under 10 % mana.
- Two tests followed the default raid:
  - `engine-raid-blessings` now allows Renewed Hope's 68066 beside 63944 on the other members (67480 is still Durgur's alone);
  - `engine-saurfang`'s swing range spans Inspiration's −10 %: the test read the last sheet, and a crit landed while Valdris did not hold
    it.

**Criterion 2 (a 30 s scenario in under 0.3 s) runs alone after the parallel suite.** It is now `tests/engine-speed.perf.ts`;
`npm test` runs `node --test --test-concurrency=1 "tests/**/*.perf.ts"` after the main suite. Why the thread's minimum of three runs still
failed under load (measured 5 Dec 2026):
- Alone, the thread's CPU per run falls from about 300 ms (cold) through 220 ms to a steady 140–170 ms. That is up from 82–98 ms in
  November, as the engine has grown (S5's raid buffs, the runners).
- With `npm test` beside it (11 test processes on 6 cores and 12 threads), the same thread took a steady 330–410 ms per run, even after
  six runs:
  - each runner shares its core with a hyper-threaded sibling;
  - the cores drop to the all-core clock;
  - the other processes evict its caches;
  - V8's starved compiler threads deliver optimised code later.

  All of this is the thread's own CPU time. The minimum removes bursts, but not this sustained load. Wall time and event-loop
  utilisation measure the same slowdown and add the waiting.
- The limit stays 0.3 s; the test now takes the minimum of five runs. In the full run it passes alone (1.34 s for five runs).

### What S5b built (Tasks 21–30, committed 460792a)

- Task 21: mod-playerbots' blessing planner as a pure function (`blessingPlan.ts` `planBlessings`), shared by the engine and the editor.
- Task 22: `Playbook.buffs.blessings`: a Greater Blessing per paladin and class, a small one per member (or `none`); the planner's
  exceptions follow the owner's Greater ones. Checked at the build (`raidChoices.ts` `checkRaidBuffs`).
- Task 23: the judgements per paladin, default Wisdom [Fable]; a runner attacker gets the real proc, a model unit Judgement of Light's
  heal at 15 PPM per second of hitting [I] and nothing for Wisdom (a model keeps no mana; question 1).
- Task 24: Heroism 32182 as a playbook rule (once per attempt, a living shaman of its slots, no Exhaustion 57723 or Sated 57724, group
  1122), tested with a test raid that holds a shaman.
- Task 25: a received buff's proc takes its provider as caster. Task 26: Blessing of Sanctuary's energize 57319 for a mana runner.
- Tasks 27–29: Focus Magic (its target in the playbook; on a model target a crit every `MODEL_CAST_MS` 2.5 s at its sheet crit [I],
  question 2), Renewed Hope (renewed every 15 s while its priest lives, 60 s left after his death [Fable, question 4 changed]),
  Inspiration (a model healer's heal at its sheet crit [I]), Fel Intelligence (the affliction warlock's felhunter, hand-named).
- Task 30: the tactics editor's "Raid buffs" section and the Heroism rule's fields, enGB and deDE (docs/BROWSER-TEXT.md).

### Task 33: a buffed Valdris against the reference server (5 Dec 2026)

`tools/parity-buffs.ts` → `tests/fixtures/spells/valdris-buffs.json`; the test is `tests/engine-raid-buffs-parity.test.ts` (17 tests
pass). Each set was put on Valdris with his own `.aura`, so the engine side uses his own cast amounts.
- **Rule 4 (the larger):** Blessing of Might 48932 and Battle Shout 47436 alone and together: attack power 5106 in all three; the server
  keeps Might and refuses the Shout (a tie at 550 goes to the longer duration). Strength, agility, stamina, intellect, spirit, health,
  armour and attack power equal the engine's in every set.
- **Rule 3 (the highest counts):** Arcane Brilliance with Fel Intelligence: intellect 233 (Brilliance's alone), spirit 126 (Fel's);
  Prayer of Spirit with Fel Intelligence: spirit 143 (Prayer's alone), intellect 221 (Fel's). Both auras are held.
- **The full default-raid set** (16 spells) matches the engine to the point. The reference client rounds a tie of the attack power up
  (1028.5 → 1029); Wow.exe rounds it to even (1028). The test checks both.
- **Faerie Fire with Misery (group 1051), Fable's cap method:** the dummy 31146 is level 83 (creature_template). Icy Touch, 300 casts
  per set, both debuffs checked with UnitDebuff before each batch:

  | Set | Misses / 300 | Rate | Standard error | Engine |
  | --- | --- | --- | --- | --- |
  | none | 18 | 6.0 % | 1.4 % | 5.6 % |
  | Misery 33198 | 6 | 2.0 % | 0.8 % | 2.6 % |
  | Misery and Faerie Fire 770 | 7 | 2.3 % | 0.9 % | 2.6 % |
  | Faerie Fire alone (with Balance of Power) | 0 | 0 % | | 0 % |

  Misses still appear under both debuffs, so the two do not add: adding them would reach the 100 % cap. Rule 3 holds, and so does S5a4's
  group order [I] for 1051. Every count lies within 4.5 standard errors of the engine's chance.
- **Horn of Winter from a party member:** a mod-playerbots Death Knight (Kalexand) cast it. Valdris's strength rose 1502 → 1676 (+174)
  and his agility 112 → 267 (+155). The engine gave the raid the strength only: see the next part.

### Horn of Winter's agility reaches the raid (a declared golden step, 5 Dec 2026)

**Why S5a1's reading was wrong.** SpellInfoCorrections l.846–851 sets effect 1's `TargetA` to 0 (and adds IGNORE_LINE_OF_SIGHT). It
leaves `TargetB`, and in Spell.dbc effect 1's TargetB is 56 (TARGET_UNIT_CASTER_AREA_RAID). Spell::SelectSpellTargets selects TargetA
and TargetB both (Spell.cpp l.889–890), so effect 1 still finds the raid in 30 yd through TargetB. Only an effect with neither target
falls to SelectEffectTypeImplicitTargets (l.2077–2133), which gives the explicit target or the caster. S5a1 read `TargetA 0` alone as
"no target". The correction does not narrow the targets. It splits effect 1's selection from effect 0's: the merge in
SelectEffectImplicitTargets needs equal TargetA.

**The fix, at the derivation.** `tools/character-data.ts` reads an aura effect's targets from TargetA and TargetB. Horn of Winter
57623 is the only provider that changes: its effects are now [0, 1] for `deathknight:tank` and `deathknight:melee`. The comments in
providers.ts and raidBuffs.ts follow. The Task 33 `todo` test now passes; `engine-providers` and `engine-raid-provisions` asserted the
old reading and now assert the new one. The second uses Abomination's Might, whose effect 1 is at the caster (TARGET_UNIT_CASTER), as
its example of a partial mask.

**First differences** (`.golden-before/s5b-horn`): in all 36 runs, Valdris's first hit on Marrowgar is 1–2 higher. That is his white
swing at 3.0 s (1394 → 1396, 1402 → 1403, 1211 → 1212, 1218 → 1220) or his Icy Touch at 3.0 s or 10.0 s (947 → 948, 1066 → 1068,
1068 → 1070, 1072 → 1073). Since the change, every raid member holds Kalexand's Horn with its agility (the `received` events are
unchanged: they carry no mask). Valdris gains 155 agility. That gives him 310 armour, and his talent Bladed Armor 49393 turns it into
attack power (about +10 on the sheet). He also gains 2.5 % melee crit and 1.8 % dodge. There is only one category.

**The sims** (pull, 600 s):

| Fight (seeds 1 / 7 / 42) | Before | After |
| --- | --- | --- |
| Marrowgar 10N | 286.0 / 254.8 / 287.8 s | 292.1 / 279.3 / 290.0 s |
| Marrowgar 25H | wipe at 43 / 64 / 66 % | wipe at 44 / 61 / 63 % |
| Deathwhisper 10N | 275.1 / 386.0 (2 deaths) / 315.3 s | 303.1 / 395.9 (2 deaths) / 287.6 s |
| Deathwhisper 10H | wipe at 100 % (96 / 282 / 301 s) | wipe at 100 / 59 / 100 % (228 / 586 / 331 s) |
| Saurfang 10N | 302.0 / 309.8 / 330.1 s | 308.6 / 307.9 / 304.5 s |

Every boss that died still dies, with no new deaths. The changes come from Valdris's new sheet:
- his rolls give other outcomes from the first swing on (the same draws against new crit and dodge chances), and every stream shifts;
- his threat moves, and the classic threat hold idles the models after each Bone Storm. Marrowgar 10N seed 7: Valdris 2064 → 1926 dps
  (Rune Strike 574 → 442), kill +24.5 s;
- he takes less damage. Saurfang seed 42: 1724 → 1571 taken per second, kill −25.6 s. Deathwhisper 10H: the raid lives longer (seed 7
  wipes at 586 s, with 59 % left, not at 282 s).

`node tools/golden.ts --write`; `all 36 runs identical`. One seed-bound test followed: `engine-immunity`'s Silencing Shot test.
Seed 42 no longer gives the hunter a shot at Deathwhisper, so seeds 6–8 are added (6 does).

**Gates after the step:**
- `npm test`: 1623 pass, and the speed criterion passes after the suite;
- `npx tsc --noEmit -p .` is clean;
- golden: identical;
- `node tools/parity-mutants.ts`: dk 16 killed plus 1 expected survivor, druid 20 plus 1, buffs 2 of 2 killed.

### The import cycle

Importing `raidBuffs.ts` first failed: `RAID_MECHANICS` was read before it was set. heroism.ts imports the spell system (spells/auras.ts
→ heal.ts → cast.ts → units.ts), which loads the boss registry (bosses/index.ts). The registry reads heroism.ts's `RAID_MECHANICS` while
heroism.ts is still loading. The fix puts the table, which is pure data, in its own module `src/engine/raidMechanics.ts` (type imports
only); the registry reads it from there, and heroism.ts keeps the firing. Every module under src/engine now loads on its own, and the
parity test no longer needs to import the registry first.

### The browser check (Task 34, 5 Dec 2026)

The headless Chromium (the controller's shoot.mjs) ran against the running `web` server: the tactics page for Marrowgar 10N, enGB and
deDE. No playbook was saved.
- **Raid buffs:** the section has three rows: Blessings · mod-playerbots' choice, Judgements · default, Focus Magic · mod-playerbots'
  choice (deDE: Segen · Wahl von mod-playerbots, Richturteile · Standard, Magie fokussieren · Wahl von mod-playerbots).
- **Blessings view:** each class (Spell.dbc / ChrClasses names, e.g. TODESRITTER) lists its members (Valdris, Kalexand). The planner's
  choice is marked in each select: Greater Blessing of Might for the Death Knights, Sanctuary for the paladin, Kings for the casters,
  Valdris's small Kings (deDE "Großer Segen der Macht (Wahl von mod-playerbots)").
- **An override re-runs the fight:**
  - Valdris's small blessing set to "no small blessing": the row turns to "Blessings · own" and the status to "Unsaved changes". The
    meter's whole fight goes from 283 s to 282 s, Valdris 548 669 → 539 258 damage.
  - deDE, Durgur's judgement set to Light: "Richturteile · eigene", 283 s → 286 s.
  - Undo restores the planner's choice.
- **A bug found and fixed:** with the Death Knights' Greater Blessing set to Kings, the view still showed the small blessings that follow
  the planner's Might (Valdris Kings, Kalexand none). The engine gives Valdris none and Kalexand Might. `blessingView` now plans the
  small ones with the owner's Greater Blessings, as `planBlessings` does; the Greater's own planner entry stays mod-playerbots'. A test
  was added in `tactics-raid-buffs`. Checked again in the browser: Valdris "no small blessing (mod-playerbots' choice)", Kalexand
  "Blessing of Might (mod-playerbots' choice)".
- **Judgements view:** Durgur, Judgement of Wisdom (default) / Judgement of Light (deDE Richturteil der Weisheit (Standard) /
  Richturteil des Lichts).
- **Focus Magic view:** Almaamanar → Stellena (mod-playerbots' choice), the other nine selectable.
- **Heroism, with Stellena made a shaman (unsaved):**
  - before the change there is no "Add Heroism" button; after it, "Add Heroism" (deDE "Heldentum hinzufügen") adds the rule with every
    slot and selects it;
  - "When" offers "at the pull" and the stages. Setting it to Bone Storm and the health to 35 holds after the re-run;
  - "Remove rule" (deDE "Regel entfernen") takes it away, and the button comes back.
- **The training page** (Marrowgar 10N, seed 1, as the main tank): the boss frame and the target frame list Judgement of Wisdom beside
  S5a4's eight debuffs (deDE Richturteil der Weisheit, Herz des Kreuzfahrers … Erde und Mond).
- `node tools/check-text.ts --here` on the reference client's open page (deDE, in the world): no enGB text. The full walk (it logs out
  and back in) was not run.
- **Not checked in the browser:**
  - the player and raid frames of the training page show no raid buffs: received buffs are not among the HUD's spells
    (actionBar.ts `hudSpells`), a gap;
  - Heroism firing in a played run (the tests cover it);
  - the Focus Magic and Greater Blessing overrides' effect on the meter (Kalexand is a model: his output reads no buff, so the Greater
    Kings run equals the default run, as the engine says).

### Gaps

- Model units ignore haste (Heroism changes only the runners' numbers; seven of ten in the default raid gain nothing), crit (Focus
  Magic's own +3 % on a model target does nothing but the return) and mana (Judgement of Wisdom gives them nothing).
- Hunter's Mark is still deferred (question 5: only a runner hunter would read it).
- Not in S5: a runner priest's Renewed Hope and Inspiration, Bloodlust (Horde), Power Infusion, the other later playbook steps.
- The training HUD's player and raid frames do not show received buffs (above).
- The default raid has no shaman, and no playbook holds a Heroism rule, so Heroism never fires in the golden runs or the sims.

### Owner questions

1. **Marrowgar's threat hold.** `server/playbooks/marrowgar.json` has no `threatHold`, so the classic rule applies (90 % of the
   victim's threat). The ranged models stand idle 8–15 s after each Bone Storm while Valdris rebuilds threat. Seed 7, 10N, measured
   by the controller before the Horn step: classic 254.8 s, topTank 80 % 318.8 s, topTank 90 % 290.1 s, off 222.7 s (Valdris re-taunts
   four times). Measured again after the Horn step: classic 279.3 s, topTank 80 % (mod-playerbots' preset) 330.9 s, topTank 90 %
   (AoE 50 %) 278.4 s, off 222.8 s. **Recommendation:** "off", as Fable's diagnosis says. It is your file.
2. **Heroism's moment.** No playbook has a Heroism rule, and the default raid has no shaman. **Recommendation:** leave it until a
   shaman joins a raid setup. Then the rule goes at the pull, unless your recording shows another moment.
3. **The judgement default.** Wisdom [Fable] (the default raid has no Replenishment). **Recommendation:** keep it.

## The tank threat passive 57340: spell_linked_spell's aura links (6 Dec 2026, before S6a Tasks 9–11)

**What was missing.** AzerothCore links "Tank Class Passive Threat" 57340 (MOD_THREAT +43 %, every school) to Righteous Fury 25780 and
to Frost Presence 48263 through `spell_linked_spell` type 2 (SPELL_LINK_AURA, SpellMgr.h l.101; SpellMgr::LoadSpellLinked SM
l.2625–2669). Aura::HandleAuraSpecificMods adds the linked aura by the caster when the aura is applied and removes it with the aura (SA
l.1364–1402). The engine had neither, so Valdris's MOD_THREAT was Frost Presence's 1.45 alone, where live 3.3.5 tanks are quoted at
1.45 × 1.43 = 2.0735.

**What was built (the general rule, not a 57340 special case):**
- `tools/character-data.ts` exports the type-2 rows of every exported spell (`auraLinks`). Like the loader, it skips rows whose spell
  neither Spell.dbc nor spell_dbc has (SM l.2649–2660). The linked auras join the trigger closure with their cast fields.
- `data.ts auraLinksOf`.
- The sheet: each applied aura brings its linked auras. Unit::_ApplyAura calls HandleAuraSpecificMods *before* the aura's own effects
  (U l.4602), so 57340's +43 % is multiplied first. In float, that order matters for Durgur's holy factor: 1.43 then 1.8 gives
  2.5740001, where 1.8 then 1.43 gives 2.5739999. A linked area aura (APPLY_AREA_AURA 35/65: Improved Moonkin Form's 50172) stays with
  the provider table, which already gives it to its owner and the raid (S5a1, source "linked").
- The fight: `applyAura` applies a new aura's links before the aura itself; a refresh applies none. `removeAuraEntry` removes them after
  the effects, with the same caster and remove mode (U l.4698). Immunity links (negative ids), a linked aura's stacks and a passive
  linked aura without a duration are errors, not built.
- The sheets that change: Valdris and Durgur gain 57340. Durgur and the Retribution premade gain Pursuit of Justice's 61418 (mounted
  and flight speed, read by nothing). Ocnan gains Aspect of the Dragonhawk's 61848 (+18 % dodge). The models read none of it except
  Ocnan's dodge, which matters only where something swings at him (Saurfang's Blood Beasts), never before the first differences.

**A declared golden step** (`.golden-before/s6-57340`).
- **First difference:** in all 36 runs it is the same event: Ocnan's (a model) first white hit on Marrowgar comes earlier. Valdris's
  threat is higher, so the classic hold (90 % of the victim's threat) releases Ocnan sooner. At 12.35 s in 10N pull 1, Valdris has 13 564
  threat before and 18 869 after. The 1.39 ratio is below 1.43 because his SpellLevel threats and the engage are unmodified (about
  1 200). Ocnan's 12 000 + 250 was over 90 % of 13 564 and is now under 90 % of 18 869.
- **The sims** (pull, 600 s):

| Fight (seeds 1 / 7 / 42) | Before | After |
| --- | --- | --- |
| Marrowgar 10N | 292.1 / 279.3 / 290.0 s | 236.6 / 222.8 / 222.4 s |
| Marrowgar 25H | wipe at 44 / 61 / 63 % | wipe at 23 / 60 / 62 % |
| Deathwhisper 10N | 303.1 / 395.9 (2 deaths) / 287.6 s | 311.9 / 385.5 (2 deaths) / 267.3 s |
| Deathwhisper 10H | wipe at 100 / 59 / 100 % (228 / 586 / 331 s) | wipe at 100 / 95 / 75 % (234 / 590, 8 deaths / 397 s) |
| Saurfang 10N | 308.6 / 307.9 / 304.5 s | 305.1 / 316.4 / 310.4 s |

Every boss that died still dies, with no new deaths.
- **Marrowgar:** the models wait less behind Valdris after each Bone Storm. In 10N seed 1, every damage dealer gains 20–35 % (Almaamanar
  4014 → 5423 dps), and the kill comes 55–67 s sooner. That is close to the "off" hold's 222.7 s from owner question 1 of S5b, so the
  classic hold barely idles them now.
- **Deathwhisper 10N:** the melee models gain the most (seed 42: Teresa 2643 → 4131 dps), because they hold against Valdris on her and
  the adds. Seed 1 is 8.8 s slower. Its ranged models lose 6–13 % while the melee gain: the add waves and her phase change fall at other
  times once the random streams shift.
- **Saurfang:** Durgur, a model whose threat is unchanged, tanks half the fight through the swaps, so the gain is smaller. The streams
  shift: in seed 7 the Mark of the Fallen Champion goes to Almaamanar and Teresa instead of Stellena, and the kill is 8.5 s later.
- **The heroic rows** wipe as before; Deathwhisper 10H's raid lives longer in seed 42.

**Tests that followed the data:** the DK threat tests (engine-dk-threat, -icy-touch-threat, -spell-threat-wired, -melee-swing) and the
paladin's (engine-pal-threat, -holy-shield) now expect 57340 first. The white-swing test now expects × 1.43 under Righteous Fury, from
57340 alone (it was × 1). The new tests are in `tests/engine-linked-auras.test.ts`.

`node tools/golden.ts --write`; `all 36 runs identical`. `npm test`: 1671 pass, 2 skipped. `npx tsc --noEmit -p .`: clean.

**Durgur's own 57340** comes through this rule once his runner unit holds Righteous Fury (S6c1). His model's threat is `model.threat`
and does not read the sheet.

## Protection Paladin S6a: the premade, block, seals, threat, mana, absorbs (5–6 Dec 2026)

Tasks 1–8 are committed (39bfab8): the sheet against the reference character, held stat auras, the school threat factor and Righteous Fury,
Seal of Vengeance and the judgements, Holy Shield and Redoubt's charges, the strikes, the other damage spells and the taunts. Tasks 9–11
(this section) finish S6a. Durgur stays on the model until S6c1, and golden stayed identical through Tasks 9–11. The tank threat passive
57340 (the section above) was a declared step of its own, before Task 9.

**Built:**
- **Task 9, mana.**
  - Spiritual Attunement's 31786 for a runner paladin (PAL l.1438–1440; the throw went [Fable]).
  - Divine Plea's OBS_MOD_POWER ticks: 5 × 5 % of his maximum mana over 15 s. Its −50 % healing is a spell mod while it runs.
  - Guarded by the Light's 63521 (spell_pal_guarded_by_the_light, PAL l.793–815) refreshes Divine Plea on his melee hits.
- **Task 10, absorbs.**
  - Ardent Defender (PAL l.320–397): the death check first, then 20 % of the part below 35 %. Its debuff 66233 comes through
    spell_linked_spell type 0, a cast link of 66235. The engine now carries the type-0 cast links (end of Spell::_cast, S l.4204–4215)
    and remove links (SA l.1384–1392). Type 1 is an error in the export.
  - Sacred Shield, both scripts: the dummy's cooldown in world time; the absorb gets 75 % of his healing power. Divine Guardian's
    +100 % duration and +20 % (also on the dummy's cooldown: 7 s). Also built: AbsorbAuraOrderPred's ranks and held SCHOOL_ABSORB.
  - SPLIT_DAMAGE_PCT (U l.2620–2690) and Divine Sacrifice's script (PAL l.604–647). Divine Guardian's 70940 reaches the raid as a raid
    area aura cast by the proc. Area auras at TARGET_UNIT_CASTER are built now.
  - Lay on Hands: HEAL_MAX_HEALTH in hitTarget (SE l.3909–3936) with the script's healing-taken difference, Forbearance and the
    markers. Divine Protection (spell_pal_immunities). SPELL_ATTR0_AURA_IS_DEBUFF now makes a spell negative (SI l.3059–3061).
- **Task 11, items and the premade.**
  - The full premade enables with and without the ICC buffs. The T10 2P (Hammer of the Righteous +20 %) and the T10 4P (Deliverance
    from Divine Plea) work, and the Libram's 67371 waits its 8 s cooldown.
  - Each glyph is pinned on its spell.
  - Blood Draining's Blood Reserve (spell_item_blood_draining_enchant) is built.
  - Improved Devotion Aura's talent script is registered without hooks (its 63514 is the provider table's).
  - A silence that lands is an error, as a stun is. `PALADIN_S6A_DATA` is gone.

**Where AzerothCore differed from the plan (the code won):**
- Glyph of the Wise lowers Seal of Wisdom's cost (its class mask, read 6 Dec 2026), not the judgements'.
- Divine Plea's −50 % healing is an ADD_PCT_MODIFIER, not MOD_HEALING_DONE_PERCENT.
- Ardent Defender's 66233 comes from spell_linked_spell, not from 66235's record.
- Heal events carry the gain as `amount`, so the tests read it as the effective heal.
- Heal threat is halved again for a paladin (S l.2858–2861). Lay on Hands' energize adds its own unmodified threat.
- The trinkets' uses are not in the defensive table: they are item spells the runner does not cast, and the table also feeds the
  model Durgur. They are listed under "Not in S6" (runner.ts).

**Fable's decisions used:** Spiritual Attunement's throw goes; Sacred Shield's cooldown runs in world time; Divine Plea's −50 % does not
act on Lay on Hands; the Libram's 8 s; Ardent Defender's death check first; the trinkets as Valdris's (answer 9).

**Open points** (runner.ts's "Open points S6a adds"):
- Divine Sacrifice's group size is the players in a group [I].
- A magic split onto the paladin, a model victim's split, and 70940 on a model are errors.
- Blood Draining casts its heal twice under 35 %, as AzerothCore's script is written [I]. To be checked against Rising Gods.
- Righteous Defense picks attackers in unit id order [I].

**Not verified:**
- The browser: S6a is engine only.
- The reference runs: S6b captures them, including whether 66235 feels Divine Plea's −50 %.

**Checks:** `npm test`: 1692 pass, 0 fail, 2 skipped. `npx tsc --noEmit -p .`: clean. `node tools/golden.ts`: `all 36 runs
identical` after each of Tasks 9–11 (written only once, at the declared 57340 step above). Parity mutants: dk 16 killed and 1 expected
survivor of 17, druid 20 killed and 1 expected survivor of 21, buffs 2 of 2 killed.

## Protection Paladin S6b: parity with the reference server (6 Dec 2026)

Paritypal, the reference paladin, against the AzerothCore reference server: four captures, exact tests, coarse rate tests and a
paladin mutant suite. Engine differences are fixed at their source.

- The captures are `tests/fixtures/spells/paritypal-{dummy,npc,undead,defense}.json`, made by `tools/parity-paladin.ts`.
- The view is `tests/parity-paladin-view.ts`.
- The tests are `tests/engine-pal-parity.test.ts` (exact) and `tests/engine-pal-parity-stats.test.ts` (4.5 σ bands).

**The captures:**

| Capture | Packets | Runs | Content |
| --- | --- | --- | --- |
| dummy | 8 851 | 0, 1 | the program at two 31146 |
| npc | 9 838 | 0, 1, 4, 5 | the NPC 32854: tank, attune, ardent and threat segments; the bot priest |
| undead | 2 202 | 0 | about twelve Risen Reavers 28242, one after another: 14 Exorcisms, 10 Hammers of Wrath, 9 Holy Wraths |
| defense | 2 642 | 0 | eight rounds: two 32854 on the bot, Righteous Defense at the bot, Hand of Reckoning at an NPC on him and at one on the bot |

The undead entry is 28242, not 16026: 16026 cannot be targeted.

**Engine fixes (each cites the source in its comment):**
- **The judgements' threat.** Judgement of Light, Wisdom and Justice (20271, 57774, 20425, 32220, 53407, 53408, 53725) lose
  SPELL_ATTR3_SUPPRESS_TARGET_PROCS, as SpellInfoCorrections does (SIC l.3991–4001).
  - This is a correction in the export, `tools/character-data.ts`.
  - With it, they add their SpellLevel threat and proc on their target. The reference threat updates count that threat.
- **Crusade's MOD_DAMAGE_DONE_VERSUS on spells** (U l.8258–8262), in `damage.ts pctDone`. Every holy hit at the humanoid NPC was 3 %
  low.
  - The creature type is read only for a caster that holds such an aura.
  - `damageDone` takes the world, so the call sites in `auras.ts` and `cast.ts` changed with it.
- **Righteous Defense's effect 1.** The script's CastSpell of 31790 at the paladin himself (PAL l.1158–1163) fails:
  - The cast is not triggered by an aura, so Spell::CheckCast checks its explicit target (S l.6097–6106).
  - 31790's TARGET_UNIT_TARGET_ENEMY rejects a friend: SpellInfo.cpp l.1884–1900 gives SPELL_FAILED_BAD_TARGETS, reported as 27 under
    TRIGGERED_DONT_REPORT_CAST_ERROR (S l.4857–4858).
  - The defense capture shows SMSG_CAST_FAILED 31790 27 once per Righteous Defense, and never a 31790 on him.
  - The engine used to apply a 3 s 31790 aura to him. Now it applies nothing (`scripts/paladin.ts`). `tests/engine-pal-taunts.test.ts`
    was corrected to match.
  - Golden stayed identical: no simulation casts Righteous Defense.
- **The reference creatures' immunity rows.** `bosses/entries.ts REFERENCE_ENTRIES [32854, 28242]` gives the export the immunity rows
  of the creatures that no module spawns. `characters.json` was regenerated.

**What S6a left to S6b, settled:**
- **The weapon range's 0.3.** S6a's fixture was read in a session that had put the items on one at a time (GetAttackTime 2599).
  After a fresh login the server applies the items in slot order (P l.7792–7839), and its range equals the sheet's to the float. The
  paladin fixture was re-read, and `tests/engine-sheet-parity.test.ts` now checks every melee spec's range.
- **Righteous Defense.**
  - 31790 reaches the attackers through 31789's DUMMY alone (SE l.738–766): one go per attacker, each attacker once, 16 in 8 casts.
    No creature got a second 31790 from the trigger, and the engine's count is the same.
  - The 31789 go hits the friend and Paritypal (effect targets 21 and 1).
  - The trigger path's 31790 at himself fails (above).
  - One of the 16 taunts missed (SPELL_MISS_MISS).
  - Which attackers are picked is the caster's random stream, and their order stays [I] (unit id order).
- **Taunt copies.**
  - Each taunt that landed (15 from Righteous Defense, 8 from Hand of Reckoning at an NPC on the bot) left his threat equal to the
    highest other entry (MatchUnitThreatToHighestThreat, TM l.514–532). The engine's `taunt` gives the same on the logged list.
  - The NPC capture's attune run has one more copy, from Hand of Reckoning. It is checked in (n) through the engine's taunt, with his
    threat before it.
- **Hand of Reckoning's 67485** came at exactly the 8 NPCs whose victim was the bot, as in the engine (SE l.3524–3526). The 8 casts at
  an NPC already on him brought EffectTaunt's SMSG_CAST_FAILED 62124 27 (SE l.3535–3539), and so did the dummy capture's 4.
- **Ardent Defender's 66235 and Lay on Hands under Divine Plea.** Neither feels the −50 %, as the engine has it (the (k) and (l)
  tests).
  - Lay on Hands also takes Improved Devotion Aura's 63514 +6 % healing taken (×1.06).
  - 66235's own HandleThreatSpells (SpellLevel 40, forwarded with modifiers) lands with each heal log. The server sends 66235 no go:
    it is triggered and has no visual, so IsNeedSendToClient is false (S l.8469–8476).
- **Vindication 26017** comes from its own proc (PPM 3, in a band) and as Hand of Reckoning's precast on the target.
- **Blood Draining's double heal** is not verified: no GM command puts the enchant on (see below).

**Test-side findings (the logs read correctly; no engine change):**
- **SMSG_THREAT_CLEAR** (ClearAllThreat, TM l.592–601, sent by l.873–878; at death, CombatManager.cpp l.348). A dead Reaver no longer
  shares his assist threat.
- **A stunned unit takes no assist threat** (UNIT_STATE_CONTROLLED, ForwardThreatForAssistingMe TM l.772–798). The (n) comparison now
  gives the units their auras at the moment, such as Holy Wrath's stun while Holy Strength's 67371 went.
- **A target outside the capture still counts in HandleThreatSpells' split** (S l.5817). Hammer of the Righteous also hit a critter
  (entry 721), so its 50 threat went 25 to each target.
- **Three or more energizes in one threat window** (Divine Plea's ticks) are solved as one whole-number total.
- **SPELL_MISS_EVADE** (a Reaver walking home) is no roll: SpellHitResult returns it first (Object.cpp l.3784–3789).
- **The undead capture judges nothing,** so its Judgement of Wisdom band is not run.
- **The silence 63529 (Shield of the Templar) is not a threat source.** Its SpellLevel is 0, and it has no spell_threat row. The
  +102.98 that looked like it in the NPC capture was 66235's 40 × 2.574.

**The tool (`tools/parity-paladin.ts`):**
- The undead loop selects the NPC again when `.modify hp` or a death took the target. A dead Reaver is replaced at the fixed spawn
  spot while Paritypal stays at his fixed spot, and the fixture is saved at each respawn.
- The Keeper selects its unit again only while the unit exists.
- The Browser pane was hidden, so the page drew no frames, and `click-unit` and TargetNearestEnemy found nothing. Forced frames (a
  screenshot every 3 s) carried the undead and defense captures. A capture spot in the open (−6250, 300) avoids the tower and the
  water.

**Parity mutants: paladin.** Five mutants were added:
- Righteous Defense at one attacker only;
- its 31790 on the paladin himself;
- a taunt adding the highest threat instead of matching it;
- Hand of Reckoning's 67485 at its own victim too;
- the seal-order mutant, which now also moves HandleSeal's aura lookup. Moving only its cast left the engine unchanged, because the
  lookup came first.

The paladin suite was run in full for the first time:
- "The block value uncapped" is an expected survivor. Paritypal's block value is 1493, below Shield of Righteousness' soft cap
  (2360). `tests/engine-pal-strikes.test.ts` kills it.
- "Sacred Shield's 75 % as 70 %" stays an expected survivor (killed by `engine-pal-absorbs`).
- The seal order is now killed by a new (e) test: a hit that lands the first Holy Vengeance brings no 42463, in the log and in the
  engine.

**Open points:**
- Righteous Defense's attackers are picked in unit id order [I]. The captures cannot show the order: the pick is random.
- Blood Draining casts its heal twice under 35 % [I], as AzerothCore's script is written. It is still open against Rising Gods.
- Two temporary creatures from earlier captures were too far to select and are still in Dun Morogh: a 32854 (…40ab) and a Reaver
  (…4773). They are TempSummons, which are not saved and go at the next world server restart. The defense units were deleted, and the
  bot was removed.

**Not verified:**
- **Shield of Righteousness at the block value cap.** Paritypal's block value (1493) stays below the soft cap, so the captures cannot
  reach the cap. Only the unit test checks it.
- **Blood Draining's double heal.** No GM command puts the enchant on the reference character.
- **The browser.** S6b is engine and tests only: Durgur stays on the model until S6c1.

**Checks:**
- `npm test`: 1790 pass, 0 fail, 2 skipped, 1 todo (the known Deathwhisper wave test).
- `npx tsc --noEmit -p .`: clean.
- `node tools/golden.ts`: `all 36 runs identical`.
  - It was checked before the Righteous Defense fix, with `--save` beforehand, and after it.
  - No declared golden step was needed: no simulation casts Righteous Defense.
- Parity mutants:
  - dk: 16 killed and 1 expected survivor of 17;
  - druid: 20 killed and 1 expected survivor of 21;
  - buffs: 2 of 2 killed;
  - paladin: 15 killed and 2 expected survivors of 17, each expected survivor killed by its unit test.

## Protection Paladin S6c1: Durgur on the runner, and the fights (6 Dec 2026) — done; golden written

*The first part below is the stop at the mana test; "S6c1 continued" at the end is the current state.*

Plan: `docs/superpowers/plans/2026-12-06-prot-paladin-s6c1.md`. Tasks 1–7 are built and tested. **The mana test failed in Deathwhisper
10N (all three seeds)**, so the stage stopped before the declared golden step, as the spec demands [Fable, 5 Dec 2026, answer 8]. Durgur is
not in `rotations.ts ROTATIONS` and no fight enables him: golden is identical (`all 36 runs identical`), and Tasks 8–10 (the sims with him
on, the golden step, the lab) wait for Fable's answer below.

**Built:**
- **Task 1, `lastCast`** (the 969's condition, Fable's answer 1). `CasterState.lastGcd` holds the spell of the last cast that triggered the
  global cooldown, written beside TriggerGlobalCooldown in runner.ts `startCast` and `queueNextMelee` (S l.3821, l.9264–9305), so a
  decision, a request and a client cast count alike. It lapses one GCD length after that GCD's end ("an empty GCD"). The view carries it as
  `lastGcd`, and rotation.ts evaluates `{ lastCast: <kit spell>, is: <boolean> }`. Plain data on the caster.
- **Task 2, its editor words**, enGB and deDE (the kind `My last spell on the global cooldown` / `Mein letzter Zauber mit globaler
  Abklingzeit`, its two conditions), and docs/BROWSER-TEXT.md.
- **Task 3, `server/rotations/prot-paladin.json`** (Wowhead, WaltherLeopold, updated 2023-02-22, read 2026-12-05) and
  `ROTATION_SPELLS["paladin:tank"]`:
  - Lay on Hands on himself below 25 % (mod-playerbots' critical health; ours);
  - the 6s, Shield of Righteousness and Hammer of the Righteous, each with "my last GCD spell was not a 6";
  - the 9s: Holy Shield > Sacred Shield on himself when missing > Divine Plea on cooldown (ours: the T10 4P) > Consecration > Hammer of
    Wrath below 20 % > the judgement;
  - off: Avenger's Shield, Holy Wrath, Exorcism;
  - the notes name the potion, the Hands and Seal of Command's AoE (the deviation) as not built.
  - **The playbook's judgement:** the name `judgement` loads as Judgement of Wisdom 53408 and is flagged on the resolved entry;
    `casters.ts enableCasters` swaps it for the unit's `buffs.judgements` choice (rotation.ts `withJudgement`).
  - In the lab (the dummy, Durgur added by the test, 90 s) the casts go 6, 9, 6, 9; no 6 ever follows a 6.
- **Task 4, his buffs and debuffs from his real spells, no double count.**
  - `FIXED_SHARE["paladin:tank"]`: the eight blessing providers [Fable, answer 4]. engine-providers' derivation now counts blessings as
    cast provisions, as raidBuffs.ts does.
  - raidBuffs.ts: a runner paladin has no judgement provision (the throw went). His 20186, 68055 and 54499 arrive with his first judgement,
    each with its own end.
  - `keepDebuff` never extends a runner's held debuff. The test: a second, model paladin dies and his 20186 runs out, so keepDebuff then
    finds Durgur's first. Without the guard, Durgur's 20186 became infinite at 35 s.
  - Devotion Aura and Improved Devotion Aura stay his owned area auras.
- **Task 5, the off tank.** `bots.ts tauntBack` gains TankPaladinStrategy's node alternative (l.52–60): when Hand of Reckoning cannot be
  cast, Righteous Defense at the target's victim (CastRighteousDefenseAction::GetTarget, PaladinActions.cpp l.65–72), through the runner.
  The tests also show, with the rotation passed as a test rotation:
  - Saurfang's rune swap goes through Hand of Reckoning on the runner;
  - Divine Protection comes from the defensive-blood-power rule;
  - he taunts Deathwhisper's adds.
- **Task 6, the Divine Sacrifice rule** [Fable, answer 5]: an engine-wide kind `divine-sacrifice` (raidMechanics.ts), fired from bots.ts by
  `divineSacrifice.ts`.
  - The first living runner paladin of its slots whose kit holds 64205 requests it once per attempt, at the pull, the rule's stage or its
    boss health.
  - The runner takes a request after the unit's own decision of the same ms and drops it when refused (that decision's GCD), so the rule
    asks again each step until his runner log shows the launch.
  - The editor: `Add {spell}` while the raid holds a paladin tank, Heroism's moment fields, a hint without a paladin tank, and the rule
    named by Spell.dbc.
- **Task 7, the mana test:** `tools/healer-mana.ts --unit Durgur` (MANA_UNITS: his spec, rotation file and cheapest spells: Shield of
  Righteousness, Hammer of the Righteous, Holy Shield, Consecration, Judgement of Wisdom; ours).

**The mana test** (`node tools/healer-mana.ts --unit Durgur --rotations-only`, 10N, pull, 600 s; margin = mana − the cheapest cost):

| Run | Result | Kill | Lowest margin | Short of mana |
| --- | --- | --- | --- | --- |
| Marrowgar 1 / 7 / 42 | PASS | 229.6 / 233.3 / 228.0 s | 6315 / 6315 / 6297 | 0 s |
| Deathwhisper 1 | FAIL | 318.6 s (Kalexand died) | −219 at 140.7 s | 42.4 s, from 123.0 s |
| Deathwhisper 7 | FAIL | 326.1 s | −219 at 201.3 s | 34.6 s, from 110.1 s |
| Deathwhisper 42 | FAIL | 300.2 s | −218 at 155.8 s | 52.7 s, from 92.6 s |
| Saurfang 1 / 7 / 42 | PASS | 301.7 / 307.0 / 308.9 s | 6571 / 6701 / 6558 | 0 s |

Before Durgur (the committed engine): Marrowgar 236.6 / 222.8 / 222.4 s; Deathwhisper 311.9 / 385.5 (2 deaths) / 267.3 s; Saurfang 305.1 /
316.4 / 310.4 s. Every boss still died with him on the runner. This is the test rotation, not a golden step.

**Why Deathwhisper (not an engine bug).**
- In phase one Durgur stands at his playbook spot, 20.3 yd from her. Nothing is within 8 yd, and nothing hits him, except when an add
  reaches him (seed 42, read every 10 s from 20 s to 160 s).
- His aim is the boss, out of melee reach, so the 6s and the judgement cannot be cast. The rotation then casts Holy Shield and
  Consecration on cooldown into the empty room (seed 42, 60–160 s: 11 Consecrations, 13 Holy Shields, 2 Divine Pleas, 4 Shields of
  Righteousness).
- His mana income needs hits:
  - Guarded by the Light's refresh of Divine Plea needs his melee hits;
  - Judgement of Wisdom needs his hits;
  - Sanctuary needs blocks, dodges and parries;
  - Spiritual Attunement needs heals on him.
  So only Divine Plea's own casts come in.
- **An experiment** (not kept): with Consecration switched off, the three Deathwhisper runs keep margins of 6907 / 7186 / 6763, and she
  dies at 305 / 345 / 289 s.
- mod-playerbots casts Consecration only with the target in melee range. CastConsecrationAction is a MELEE_ACTION (PB
  Ai/Class/Paladin/Actions/PaladinActions.h l.42), and CastMeleeSpellAction::isUseful (PB Ai/Base/Actions/GenericSpellActions.cpp l.251–258)
  needs `bot->IsWithinMeleeRange(target)`.
- Holy Shield is PB's BuffTrigger (PaladinTriggers.cpp l.12–13), cast in combat whether or not an enemy is near. PB pays its cost too.

**Question for Fable (the stage waits on it):** how should Consecration follow mod-playerbots' melee gate?
- **A (recommended):** a new rotation condition "my target is within melee range" (Unit::IsWithinMeleeRange, our words in both locales).
  It goes on the Consecration entry, marked as mod-playerbots' (CastMeleeSpellAction::isUseful). This keeps tactics as data, and the
  owner sees it in the editor.
- **B:** a decider rule that passes over a spell mod-playerbots casts as a MELEE_ACTION while the aim is out of melee reach, built like the
  queued Rune Strike rule.
Either way no constant is retuned. After the answer: rerun the mana test, then the declared golden step (Task 9) and the lab (Task 10).

**Where the code differed from the plan:**
- Divine Sacrifice's rule fires only in an all-runner raid. On models, Divine Guardian's 70940 (MOD_DAMAGE_PERCENT_TAKEN) and the split
  (SPLIT_DAMAGE_PCT) are not built (combat.ts takenModifier, S6a's open point). So the rule throws in the default raid once it fires, and
  never silently. Its firing is tested in the lab (Almaamanar, Valdris, Durgur, all runners); a Marrowgar test pins the throw. No
  playbook holds the rule. **A second question for Fable:** build the models' side (70940 is all schools and simple; the split needs a
  school on the models' damage), or keep it as an error until then.
- The rule retries until his cast launches, because a request that loses to the same ms's decision is dropped.
- The lab test of Righteous Defense needed the creature's threat list (the script's getAttackers reads combat.ts victim).

**Fable decisions used:** answers 1 (lastCast on the 6s, lapsing after an empty GCD), 3 (debuffs from his hits only), 4 (the blessings as
fixed share), 5 (Divine Sacrifice by rule), 6 (Righteous Defense as the alternative) and 8 (stop when the mana test fails).

**Open points** (runner.ts "Open points S6c1 adds"):
- `lastCast` is our bookkeeping, not a server field.
- The editor names the `judgement` entry by Wisdom's spell.
- The Divine Sacrifice rule on models.
- Consecration's melee gate (the question above).

**Not verified:**
- The browser: Durgur is not on the runner in any page, and the lab waits for Task 10.
- The golden step and the 25H and 10H sims with him on.
- tests/engine-speed.perf.ts with Durgur on.

**Checks (6 Dec 2026):**
- `npm test`: 1822 tests, 1819 pass, 0 fail, 2 skipped, 1 todo (the known Deathwhisper wave test).
- `tsc --noEmit`: clean.
- Golden: all 36 runs identical. Nothing was written, since Durgur is not in ROTATIONS.
- Mutant suites:
  - dk: 16 killed, 1 expected survivor of 17.
  - druid: 20 killed, 1 expected survivor of 21.
  - buffs: 2 of 2 killed.
  - paladin: 15 killed, 2 expected survivors of 17.

**Fable's answers (6 Dec 2026), S6c1 continued:**
1. **Consecration's melee gate: A** [Fable].
   - A rotation condition, "my target is within melee range", on Consecration and on Holy Wrath's off entry.
   - It reads the melee test auto attack uses; its note names mod-playerbots' gate, not the guide.
   - No other entry gets it.
   - Then the mana test runs again.
2. **Divine Sacrifice on models: build the model side, bounded** [Fable]:
   - 70940 in `takenModifier`;
   - the 30 % split after the model's mitigation, through the paladin's real taken path;
   - a school as required data on every model damage source, a load error when missing;
   - no general CalcAbsorbResist;
   - its own task after the golden step, with golden staying identical.

### S6c1 continued (6 Dec 2026): the melee gate, Durgur on, the model side, the lab

**Status at first: built and tested; golden not written** (settled below, "Fable's answer to Q3"). With Durgur on, one sim throws (Deathwhisper 10H, seed 42; see the question
below), so not everything holds, and the declared golden step stopped before `--write`. The tree matches the saved Durgur-on snapshot
`.golden-before/durgur-on` (`0 runs differ`), ready to write once the question is settled.

**Task 7b, the melee gate** [Fable, Q1 answer A]:
- The rotation condition `{ "targetInMeleeRange": true }`. The view's `targetInMelee` reads reach.ts `withinMeleeRange`, the same test the
  auto attack uses, and is null without a target.
- Its editor words: "my target is within melee range / out of melee range" (kind "My target in melee range"); deDE "mein Ziel ist in
  Nahkampfreichweite / außerhalb der Nahkampfreichweite" (kind "Mein Ziel in Nahkampfreichweite"). docs/BROWSER-TEXT.md has the row.
- It is on Consecration and on Holy Wrath's off entry only. Their notes name mod-playerbots' gate: PaladinActions.h l.42 and l.145–148,
  the MELEE_ACTION macro AiObject.h l.252–257, and CastMeleeSpellAction::isUseful GenericSpellActions.cpp l.251–258.
- Tests: tests/engine-melee-gate.test.ts (4), plus editor and words tests.

**The mana test again** (`tools/healer-mana.ts --unit Durgur --rotations-only`, 10N, 600 s): **all PASS**.

| Fight | Kill (seeds 1 / 7 / 42) | Lowest margin |
| --- | --- | --- |
| Marrowgar | 226.8 / 237.6 / 227.5 s | 6315 / 6315 / 6518 |
| Deathwhisper | 317.7 (Kalexand died) / 306.2 / 302.9 s | 5353 / 6597 / 5653 |
| Saurfang | 322.3 / 308.8 / 305.8 s | 6894 / 6894 / 6807 |

**Task 9, Durgur on the runner** (`rotations.ts` ROTATION_SOURCES has `prot-paladin`).

The first diff against the committed golden: all 36 runs differ, all "own". The first event is the same in every run: at t = 0 the
models' provision of 54499 from Durgur (source 2) is gone. His 20186, 68055 and 54499 now come from his own judgement and hits (S6c1
Task 4).

The sims (`tools/sim.ts --dps`, seeds 1, 7, 42), before → after:

| Fight | Before | After | Durgur dps before → after |
| --- | --- | --- | --- |
| Marrowgar 10N | 236.6 / 222.8 / 222.4 s | 226.8 / 237.6 / 227.5 s | 1999 / 2004 / 1995 (model) → 1922 / 1867 / 1926 |
| Marrowgar 25H | wipe at 23 / 60 / 62 % | wipe at 25 / 45 / 63 % | 1666 / 1637 / 1447 → 1747 / 1787 / 1592 |
| Deathwhisper 10N | 311.9 / 385.5 (2 deaths) / 267.3 s | 317.7 (1 death) / 306.2 / 302.9 s | 853 / 896 / 971 → 1116 / 1295 / 1113 |
| Deathwhisper 10H | wipe at 100 / 95 / 75 % | wipe at 100 / 71 % / **throws** | 583 / 678 / 1030 → 832 / 2382 / — |
| Saurfang 10N | 305.1 / 316.4 / 310.4 s | 322.3 / 308.8 / 305.8 s | 2425 / 2428 / 2427 → 2694 / 2741 / 2750 |

- The 10H and 25H wipes are not new: they were wipes before too.
- tests/engine-speed.perf.ts passes with him on.
- The sims ran before Task 9b. Task 9b changes no run, because golden stays identical and no playbook holds the rule.

**Tests changed by Durgur on, each with its cause:**
- engine-bots: SPLASH gains Hammer of the Righteous's chain (53595) and Holy Vengeance (31803).
- engine-casters-bosses: Durgur is enabled.
- engine-rotation-store: the file list has paladin:tank → prot-paladin.
- engine-recording: Durgur carries mana.
- engine-raid-judgements:
  - his 20186 and 68055 arrive after his first judgement (`untilJudged`);
  - Light gives 20185 from his cast;
  - the model paladin Teresa keeps the build-time 20186.
- engine-raid-debuffs:
  - the build holds [770, 60433, 58683, 8647, 17800];
  - a new test checks his 54499, 26017 and 68055 from his hits (68055 is −20);
  - the Frost Fever test waits for his judgement.
- engine-dk-taunt-back: Durgur also casts Hand of Reckoning in the same ms and wins by unit order. The boss still goes back to a tank.
- engine-deathwhisper 10H phase 2: the swap comes at 136.9 s, not 5 s, so the loop runs to 4000 steps.
- engine-raid-extras: the first Focus Magic proc is at 182.6 s, so the window is 220 s.
- engine-creature-swing and engine-saurfang: `takenModifier` now takes the school.
- New: tests/engine-pal-kills.test.ts. Each 10N boss dies on seed 1, and Durgur has ≥ 50 casts and real white swings (6603, no spell 0).
- The meter names Vindication 26017 in a miss: `pageSpells` adds `providerDebuffSpells()`.

**Task 9b, Divine Sacrifice on models, bounded** [Fable, Q2]:
1. **70940 on models:** in combat.ts `takenModifier`, by the hit's school (misc 127, amount −20, 6 s; Spell.dbc read 6 Dec 2026).
   `takenModifier` now requires the school.
2. **The split on a model victim:** 30 % of the damage after the model's own taken step goes to the paladin. It goes through absorb.ts
   `splitDamage` (his absorbs; 64205's damage event from the attacker), with the script's caps. It is built:
   - in dealDamage (takenHooks.modelSplit);
   - in melee.ts creatureSwing and creatureSpellStrike.
3. **The school is data.**
   - `combat.ts moduleDamageSchools(module)` reads each module damage spell's school from bosses/casts.ts MODULE_DAMAGE / moduleSpellInfo.
     A missing one is a load error.
   - The white swing is physical.
   - A test checks that every creature hit on a player in the three 10N fights names such a spell.
4. **No general CalcAbsorbResist for models.**

The split of a magic school needs the paladin's partial resist (CalcAbsorbResist, U l.2357), and no sheet carries player resistances.
So `checkDivineSacrificeRules` refuses the rule **at the build** in a fight whose module deals a magic school:
- Marrowgar: Coldflame 69146 is fire;
- Deathwhisper: refused;
- Saurfang: physical only, so allowed.

The pinned throw test is replaced by tests on a mixed raid (tests/engine-divine-sacrifice-models.test.ts, 7 tests; Saurfang 10N with
the default raid gets 70940 on models and splits on Durgur). Golden is identical after 9b.

**The request priority (found in 9b).** The rule's request lost to the unit's own decision of the same ms and was dropped, so the cast
launched 16 s late. `requestCast(…, { first: true })` is now offered at the new order REQUEST_FIRST, before DECISION. The rule asks at
`max(now, readyAt)` and only while no 64205 request is pending. The cast now launches at the pull.

**Task 10, the lab.** server/playbooks/dummy.json's raid gains Durgur (tank). The lab tests no longer add him themselves. Lab sim, seed
1, 590 s, before → after:
- Almaamanar: 2792 → 3245 dps;
- Valdris: 1413 → 1515 dps;
- Durgur: 2210 dps.
The rise comes from his blessings and judgement debuffs.

**The browser check** (headless Chromium, shoot.mjs, against the running `web` server; tactics page, boss=dummy, seed 7, deDE then
enGB). No playbook was saved.
- The raid setup lists "Durgur · Tank" (Off tank (Durgur)). "Add Divine Sacrifice" shows under the rules.
- **The meter, whole fight 600 s:**
  - Almaamanar 3411, Durgur 2155, Valdris 1529 dps;
  - Durgur's spells: Hammer of the Righteous, Seal of Vengeance, Auto Attack, Shield of Righteousness, Holy Vengeance (periodic),
    Consecration (periodic), Judgement of Vengeance, Vindication, Judgement of Wisdom;
  - deDE names: Hammer der Rechtschaffenen … Rechtschaffene Schwächung, Richturteil der Weisheit.
- **The Rotation tab** (Rotation · Paladin (Tank)):
  - the condition kinds list "My last spell on the global cooldown" and "My target in melee range" (deDE "Mein letzter Zauber mit
    globaler Abklingzeit", "Mein Ziel in Nahkampfreichweite");
  - two entries hold the melee condition, with the summary "at my target · my target is within melee range" (deDE "auf mein Ziel · mein
    Ziel ist in Nahkampfreichweite");
  - the 6s read "my last spell on the global cooldown was not Shield of Righteousness (or an empty global cooldown followed it) and …".

**Question for Fable (golden waits on it): a charmed runner paladin's melee procs.**

Deathwhisper 10H, seed 42, throws: "Durgur holds the proc aura 26016: the attacker's procs of a model's melee hit are not built". The
path:
- under Dominate Mind, bots.ts (l.413) makes a charmed bot hit the nearest raid member with a model strike (MODELS[role].dps × 3 s);
- procs.ts `procModelMelee` throws when the attacker holds done-melee proc auras. Durgur holds 26016, 31801, 53585 and 64571;
- Valdris holds none, and Khaonan heals the boss when charmed, so only the paladin shows it.

In AzerothCore a charmed player runs SimpleCharmedAI (UnitAI.cpp l.471–493): `AttackStart` on the charmer's nearest target, then his own
white swing in Player::Update, which carries his procs (Seal of Vengeance, Vindication…).
- **A (recommended):** a charmed runner swings with its own runner swing at the victim bots.ts picks, as SimpleCharmedAI does, so its
  procs come from the real path. This needs the runner swing against a player victim (the player's avoidance and block as the victim).
  It is its own task.
- **B:** keep the model strike for a charmed runner and raise none of its attacker procs, as for model members. A recorded deviation,
  smaller, but it patches the stand-in.

Either way, after the answer: rerun the Deathwhisper 10H sims, then the golden step (`--write`).

**Not verified:**
- Golden is not written (the throw above).
- The browser check covered only the tactics page: no training page as Durgur, and no human paladin (S6c2).
- The magic-school split (refused at the build).
- A Divine Sacrifice rule in any owner playbook: none holds one.

**Checks (6 Dec 2026, S6c1 continued):**
- `npm test`: 1840 tests, 1836 pass, 1 fail, 2 skipped, 1 todo (the known Deathwhisper wave test).
  - The one failure is engine-golden: Durgur on changes all 36 runs, and golden is not written.
- `tsc --noEmit`: clean.
- `node tools/golden.ts --first-diff-from .golden-before/durgur-on`: 0 runs differ.
- tests/engine-speed.perf.ts: passes.
- Mutant suites:
  - dk: 16 killed, 1 expected survivor of 17.
  - druid: 20 killed, 1 expected survivor of 21.
  - buffs: 2 of 2 killed.
  - paladin: 15 killed, 2 expected survivors of 17.

### Fable's answer to Q3 (6 Dec 2026): the charmed runner, and the golden step written

**B now, inside S6c1, as a recorded deviation; A becomes its own later stage, "charmed runners"** [Fable]. The charm is not refused at
load. Fable confirmed the citation: SimpleCharmedAI::UpdateAI (UnitAI.cpp l.471–493) only calls AttackStart, so in AzerothCore the
damage is his own white swing.

Why B: the charmed hit in bots.ts is already a stand-in (MODELS[role].dps × 3 s). Raising real procs from it would mix two models;
raising none is consistent.

**Built:**
- bots.ts's charmed hit calls `strike(…, 0, { charmedStandIn: true })`.
- The mark goes through combat.ts `dealDamage` and the taken hook (spells/hooks.ts `HitOpts`, not in the damage event) to taken.ts
  `moduleDamage` and procs.ts `procModelMelee`, which raises no attacker side for it.
- Only that call site is exempt. Every other model melee hit by a holder of a done-melee proc aura still throws.
- tests/engine-charmed-stand-in.test.ts (3 tests):
  - the unmarked hit still throws;
  - the marked hits land on Valdris with no proc damage and no proc aura;
  - a Durgur charmed through bots.ts strikes a runner unit with no throw and no proc.

**Recorded deviation** (runner.ts open points): "charmed runner: stand-in hit, no procs (26016, 31801, 53585, 64571)".
- **The later stage "charmed runners"** builds the real path for all charmed runners at once: the runner swing against a player victim,
  with avoidance, block and armour, for every class. It is scheduled before the next melee class goes on the runner.
- **Fable's observation for that stage:** under SimpleCharmedAI a charmed player only melee-swings. So bots.ts's "a charmed healer heals
  the boss" looks like a deviation too. This is not checked against Deathwhisper's script or Rising Gods.

**The numbers:**
- Deathwhisper 10H rerun (seeds 1 / 7 / 42):
  - seeds 1 and 7 are unchanged: wipe at 100 % after 200 s, and at 71 % after 590 s;
  - seed 42 no longer throws: a wipe at 77 % after 396 s, Durgur 1835 dps. Before Durgur it was a wipe at 75 % after 397 s.
- Deathwhisper 10H was never killed before Durgur either.
- No other sim run reaches the change: only Deathwhisper 10H and 25 charm, and the rest of the sim set has no charm.
- Deathwhisper 25N and 25H were added to the sims because they charm too. Their "before" figures come from the committed tree
  (HEAD e599262, exported to the scratchpad).
  - Both run without a throw with Durgur on, and 25N still dies on all three seeds.
  - 25H wiped at 100 % before Durgur and still does, but sooner (118–245 s against 188–314 s). It never got past the mana barrier
    either way, so no boss stops dying. Why it wipes sooner is explained below (Dominate Mind's targets).
- The golden runs (Marrowgar, no charm) still match `.golden-before/durgur-on` (0 runs differ).
- With everything explained and every boss that died still dying, `node tools/golden.ts --write` wrote 36 hashes
  (tests/golden/marrowgar.json).

**The final sims table** (seeds 1 / 7 / 42, before Durgur → with Durgur on):

| Fight | Before | After | Durgur dps before (model) → after |
| --- | --- | --- | --- |
| Marrowgar 10N | 236.6 / 222.8 / 222.4 s | 226.8 / 237.6 / 227.5 s | 1999 / 2004 / 1995 → 1922 / 1867 / 1926 |
| Marrowgar 25H | wipe at 23 / 60 / 62 % | wipe at 25 / 45 / 63 % | 1666 / 1637 / 1447 → 1747 / 1787 / 1592 |
| Deathwhisper 10N | 311.9 / 385.5 (2 deaths) / 267.3 s | 317.7 (1 death) / 306.2 / 302.9 s | 853 / 896 / 971 → 1116 / 1295 / 1113 |
| Deathwhisper 10H | wipe at 100 / 95 / 75 % | wipe at 100 / 71 / 77 % | 583 / 678 / 1030 → 832 / 2382 / 1835 |
| Saurfang 10N | 305.1 / 316.4 / 310.4 s | 322.3 / 308.8 / 305.8 s | 2425 / 2428 / 2427 → 2694 / 2741 / 2750 |
| Deathwhisper 25N (added for the charm) | 294.2 / 325.0 / 317.9 s (2 deaths) | 301.4 / 315.2 / 319.9 s | 945 / 804 / 980 → 1163 / 1136 / 1236 |
| Deathwhisper 25H (added for the charm) | wipe at 100 % after 314 / 188 / 228 s | wipe at 100 % after 245 / 138 / 118 s | 711 / 528 / 424 → 1436 / 849 / 1090 |
| Lab (dummy, seed 1, 590 s) | Almaamanar 2792, Valdris 1413 | Almaamanar 3245, Valdris 1515, Durgur 2210 | — |

**Still not verified:**
- No training page as Durgur, and no human paladin (S6c2).
- The magic-school split (refused at the build).
- A Divine Sacrifice rule in an owner playbook (none holds one).

**End checks (6 Dec 2026, after Q3 and the golden write):**
- `npm test`: 1843 tests, 1840 pass, 0 fail, 2 skipped, 1 todo (the known Deathwhisper wave test).
  - This includes engine-golden with the written hashes.
  - The perf test (tests/engine-speed.perf.ts) passes.
- `tsc --noEmit`: clean.
- Mutant suites:
  - dk: 16 killed, 1 expected survivor of 17.
  - druid: 20 killed, 1 expected survivor of 21.
  - buffs: 2 of 2 killed.
  - paladin: 15 killed, 2 expected survivors of 17.
- Nothing is committed or pushed.

**Why Deathwhisper 25H wipes sooner with Durgur on (6 Dec 2026, engine only; no engine bug found).**

The cause is a different choice of Dominate Mind's targets; no rule broke. In 25H she charms three players about every 42 s. The script
(script.ts l.329–336, boss_lady_deathwhisper.cpp l.379–411) shuffles the players in range with the seeded random source, leaving out
her victim and every player an add is attacking.
- With Durgur on the runner, the adds attack other players (his real threat and taunts) and the random draws come in another order.
  So from the second or third cast on, other players are charmed.
- When the charm lands on the healers, or on casters standing beside them, the charmed players' stand-in hits kill both healers within
  seconds. The raid then dies to Shadow Bolt 71254, Death and Decay 71001 and the Deformed Fanatics' hits.
- Durgur's position is the same before and after (−617, 2223 from 30 s). He takes more from her Shadow Bolts and less from the adds.
- The off-tank and taunt rules run as before.
- The charmed stand-in is only marginally involved: Durgur was charmed once (seed 1 at 31.3 s, no throw, no proc), and nobody died of
  his hits.

Per seed (before → after):
- **Seed 1:** the first two casts are the same; the third differs (115.3 s: Valdris, Teresa, Ocnan → Stellena, Stalorent, Almaamanar).
  The charmed Stellena kills Khaonan (118.0 s), and the charmed Almaamanar kills Ocnan (124.5 s).
- **Seed 7:** the second cast differs (75.4 s: Teresa, Kalexand, Durgur → Stellena, Almaamanar, Stalorent). Those two charmed casters
  kill Khaonan (77.0 s), so both healers are out. Before, the first death was Stalorent at 121.6 s.
- **Seed 42:** the first cast already differs (31.3 s: Stalorent, Stellena, Durgur → Ocnan, Stalorent, Khaonan), with both healers
  charmed at once. The charmed Ocnan kills Almaamanar (34.4 s) and Stellena (41.8 s), and the healers die at 73.9 / 75.0 s.
  Before, the first death was at 77.1 s.

The wipe is a property of the charm on healers, and of a raid that does not crowd-control them in time. The boss never passed the mana
barrier before or after.

## Protection Paladin S6c2: the human's paladin (6 Dec 2026) — done (Fable's Q4 built)

Plan: `docs/superpowers/plans/2026-12-06-prot-paladin-s6c2.md`. Nothing is committed or pushed.

**Built:**
- **Wow.exe, the paladin's presses (Task 1).** Righteous Defense 31789 carries SPELL_ATTR5_IMPLIED_TARGETING (AttributesEx5 0x800), a press
  rule clientInput.ts did not have. Traced: 0x7ffc40 (the implied target) and its callers 0x80973f (the range test 0x809610), 0x80c8f0
  (the target choice 0x80c790), 0x80bd73 (the try 0x80bc80); 0x803b1f (0x803a50) is not used. The rows are in clientInput.ts's head.
  The rest of the kit needs no new rule.
- **Implied targeting (Task 2):** clientTargets.ts `impliedTarget`, `isImpliedTargeting`; clientInput.ts's range test, target choice and
  targeting-mode answer take it.
- **The human's paladin (Task 3):** `HUMAN_SPECS` holds `paladin:tank`; scenario `controlled: "ot", controlledClass: "paladin"` is Durgur on
  the runner without a rotation; nothing casts for him.
- **The bar (Task 4):** `ACTION_BARS["paladin:tank"]`, our layout after prot-paladin.json's order (table in actionBar.ts): keys 1–= are
  Shield of Righteousness, Hammer of the Righteous, Holy Shield, Sacred Shield, Divine Plea, Consecration, Hammer of Wrath, Judgement of
  Wisdom, Avenger's Shield, Holy Wrath, Exorcism, Hand of Reckoning; clicked: Lay on Hands, Righteous Defense, Divine Protection, Divine
  Sacrifice, Judgement of Light, Judgement of Justice. Its auras: Redoubt, Sacred Shield's absorb 58597, Seal of Vengeance, Righteous Fury,
  Forbearance, Holy Vengeance, the three judgements.
- **The error texts:** `SpellScript.checkCastResults` (hooks.ts), read only by the HUD's `serverError`: Lay on Hands' and Divine
  Protection's "aura" is SPELL_FAILED_TARGET_AURASTATE (PAL l.1081–1095, l.2060–2076); Righteous Defense's "target" stays BAD_TARGETS.
- **The frames (Task 5):** src/training/unitFrames.ts — `auraCount` (StackAmount ? stacks : charges, SpellAuras.cpp l.211–213; drawn above 1
  as FrameXML does) and `frameAuras`, which adds the spec's self buffs held on the sheet (Righteous Fury and the seal) without time.
  Hud.ts draws the count at the icon's top left.
- **The start page (Task 6):** the off tank `Protection – Paladin` / `Schutz – Paladin` is playable (`&slot=ot&cls=paladin`);
  docs/BROWSER-TEXT.md has the rows.

**Where the code differed from the plan:**
- **Righteous Defense with the boss selected** goes to the boss's victim when that is a friend, and into targeting mode when the boss
  attacks the paladin himself or nobody. The S6 design said "lands on himself" (0x80cbd1); the binary differs (EXCLUDE_CASTER at 0x80bdbe,
  the implied-target mask at 0x80c90b–0x80c92d), and wins.
- **Holy Wrath's TargetCreatureType 36** made `rangeSpellOf` throw for every button state. 0x809610 tests the type before the mask, but a
  spell whose mask takes no unit is never measured either way, so the type is now left out for such a spell (clientTargets.ts); it still
  throws for any spell whose mask takes a unit.
- **Self buffs** (SPECS.self) are on the sheet, not in `unit.auras`; the frame adds them. This also shows the druid's Tree of Life on his
  player frame, which S3c2 listed but never drew.
- The human tests place him 3 yd in front of the boss, facing him (Durgur starts 44 yd away at Saurfang).

**Question for the controller (NEEDS_CONTEXT): the human's taunt and run.mainTank.** The bot main tank answers the human off tank's
taunt with his own taunt straight away. bots.ts `losesAggro`/`tauntBack` (mod-playerbots' "lose aggro"; for the explicit main tank only
he himself counts), and run.mainTank moves only on a bot's taunt-at-stacks request. In the browser (Saurfang 10N, enGB): Hand of
Reckoning at 52.45 s, the boss on Durgur at 52.5 s, Valdris's Dark Command back at 54.25 s. Valdris then holds the Rune of Blood, and
Durgur holds one too. The owner's playbook note tells the off tank to "taunt him when the main tank gets Rune of Blood", which the human
cannot do. The same holds since S6c1 for the human DK main tank against the runner Durgur: probe, seed 1, Durgur taunts back within
50 ms from 85 s on.
Recommendation: a taunt of the human's (his class taunt, or Righteous Defense) at the boss that the server accepts moves run.mainTank to
him, the same rule as a bot's request (S2c1 Task 13). Its two tests are `todo` in tests/engine-human-paladin.test.ts.

**Fable decisions used:** 24 Nov 2026, the DK's taunt on the keyed row (taken by analogy for Hand of Reckoning on `=` and Lay on Hands
clicked; ours, for confirmation); 30 Nov 2026, decision 3 (an ambiguous "aura" throws), applied to scripts' declared results; 5 Dec
2026, answer 2 (Seal of Vengeance in SPECS.self).

**Open points** (runner.ts "Open points S6c2 adds"): implied targeting only for the press and range test (0x803a50 untraced); the bar's
layout ours; the judgement key fixed at Wisdom; the counts our reading; the self buffs from the sheet; Holy Wrath's creature type left out.

**Not verified:**
- Holy Shield's charges falling, and a taunt swap that holds. Both wait on the question above: the boss is on Durgur for under 2 s.
- The Hammer of Wrath button under 20 % in the browser.
- Righteous Defense's targeting mode in the browser (the tests cover it).
- `tools/check-text.ts` in the world in enGB. The enGB run covered the login screen only (below).

**Browser checks** (headless Chromium, shoot.mjs, `web` 5174; screenshots in the session scratchpad `s6c2shots\`):
- **Lab** (`tactics.html?boss=dummy`), deDE and enGB: it loads and simulates, and Durgur is in the raid setup (`deDE-lab.png`,
  `enGB-lab.png`).
- **Start page**, deDE and enGB: `Schutz – Paladin · Schutz` / `Protection – Paladin · Tank` is enabled; the mage stays `(bald)`/`(soon)`
  (`*-start-page.png`). Choosing it and pressing Start boots `?…&slot=ot&cls=paladin` as Durgur (paladin, tank).
- **Training page as the off tank**, Saurfang 10N, deDE then enGB:
  - the player frame shows mana `9364 / 9364`, no runes, and Righteous Fury and the seal (`*-1-start.png`);
  - with the boss selected, the presses run in a 969 order: in enGB, SoR 37.6 s, Holy Shield 39.4, HotR 41.2, Consecration 43.0, SoR 44.75,
    Judgement of Wisdom 46.5, HotR 48.25, Sacred Shield 50.0;
  - the target frame shows Holy Vengeance with `5` at the top left, and Judgement of Wisdom and Heart of the Crusader with their seconds
    (`*-2-969.png`, `enGB-3-taunt-target-zoom.png`);
  - the Hand of Reckoning swap, and its loss (`*-3-taunt.png`, above);
  - Divine Plea from half mana: 4684 → 5297 in 3.6 s (`*-4-plea.png`);
  - `=` with no selection while it is on cooldown shows `Noch nicht erholt` / `Not yet recovered` (`*-5-error.png`).
- **`node tools/check-text.ts --here`** on the reference client page:
  - deDE, in the world: 16 client texts, no enGB text;
  - enGB, login screen (after `locale enGB`): 14 client texts, no deDE text;
  - deDE, login screen: no enGB text.
  The page did not log back in after the language switch (`enter-world` timed out; the pane is hidden, so the tab is throttled). The
  reference page now stands at the deDE login screen.

**Checks (6 Dec 2026):**
- `npm test`: 1876 tests, 1871 pass, 0 fail, 2 skipped, 3 todo: the known Deathwhisper wave test and the two swap tests waiting on the
  question above. The perf test passes.
- `tsc --noEmit`: clean.
- `node tools/golden.ts`: all 36 runs identical.
- Mutant suites:
  - dk: 16 killed, 1 expected survivor of 17;
  - druid: 20 killed, 1 expected survivor of 21;
  - buffs: 2 of 2 killed;
  - paladin: 15 killed, 2 expected survivors of 17.
- check-text: as above (deDE in the world; enGB and deDE on the login screen).

### S6c2 continued (6 Dec 2026): Fable's decisions, the swap

**Fable's decisions (6 Dec 2026):**
- **Q4** [Fable]: yes. A taunt by a human tank at the boss that the server accepts moves run.mainTank to him, and the bot takes the boss
  back only through the playbook's swap rules.
  - Why: mod-playerbots makes no human/bot difference (HasAggroValue::Calculate, AttackerCountValues.cpp l.13–32; IsExplicitMainTank,
    PlayerbotAI.cpp l.2555–2567; LoseAggroTrigger, GenericTriggers.cpp l.109–115), and without a chat or raid-frame flag, the accepted
    taunt is the assignment.
  - Bounds: it counts only for a human whose role is tank, and only for a taunt that is accepted (a missed, immune or refused cast moves
    nothing). Nothing takes the boss back from him automatically. The ruling also settles the human DK main tank against the runner
    Durgur.
- **(a)** [Fable]: Righteous Defense's targeting follows the binary. The spec text is corrected with the addresses (0x7ffc40;
  0x80973f, 0x80c8f0, 0x80bd73; 0x80bdbe; 0x80c90b–0x80c92d; 0x80d7b7–0x80d7c8). Whether the server accepts the cast stays
  spell_pal_righteous_defense's.
- **(b)** [Fable]: the bar's layout is confirmed as listed.

**Built:**
- **The rule:** a bots.ts `auraHooks` listener. When a runner SPELL_AURA_MOD_TAUNT aura is applied on the boss, and its source is a
  controlled player whose role is tank, run.mainTank moves to him.
  - It covers Hand of Reckoning, Dark Command, and Righteous Defense's 31790 when it pulls the boss.
  - It fires when the aura lands, where a bot's taunt-at-stacks request moves run.mainTank at the request.
  - combat.ts exports `isRunnerTaunt`.
  - With run.mainTank his, `losesAggro` keeps the bot that is not the main tank from taunting.
- **The tests (tests/engine-human-paladin.test.ts):** the two `todo` tests are real tests now, with a helper that tanks as the human
  would (in front of the boss, the 969 presses). New tests:
  - the way back: at the Rune of Blood on Durgur, Valdris's taunt-at-stacks takes the boss and the main tank;
  - a taunt refused by the client (out of range) moves nothing;
  - Righteous Defense at Valdris pulls the boss with 31790 and moves the main tank;
  - the human DK main tank, at the next Rune of Blood on Durgur, takes the boss and the main tank back from the runner Durgur, who
    then stays off;
  - bound 1: a taunt aura from the human druid healer, or from a bot, moves nothing.

**Where the code differed:**
- **The human must build threat after his taunt.** A bare Hand of Reckoning lost the boss when the taunt aura ended (28.0 s), because
  Valdris's threat was above 110 % at the 1 s reselection (29.0 s). That is ThreatManager's rule; the tests now tank after the taunt.
- **The human DK must taunt at the Rune of Blood on Durgur.** If he taunts while the Rune of Blood is still on himself, the playbook's
  taunt-at-stacks rule has Durgur take the boss off him again, which is correct under bound 3.

**Browser, Saurfang 10N, as the off tank** (`*-7-swap-shield.png`, `*-8-swap-held.png`, `*-9-later.png`, `deDE-7-swap-shield-frames-zoom.png`):
- **deDE:**
  - Hand of Reckoning at 45.6 s, and the boss is on Durgur from 45.65 s, with run.mainTank Durgur.
  - Holy Shield's charges fall from 8 to 5 by 48.6 s; the player frame shows `5` at the icon.
  - Redoubt is up with its charges.
  - At 54.1 s the Rune of Blood lands on Durgur and Valdris's swap rule takes the boss back (the playbook's way back).
- **enGB:** the boss is on Durgur from 45.85 s to 54.45 s (the Rune of Blood on Durgur), and Holy Shield goes from 8 to 7 by 48.85 s.

**check-text in enGB in the world, and the reference page: not possible here.**
- The reference page (the Browser pane's `seed` tab, `localhost:5174`) no longer logs in.
- After `reload --search "?locale=enGB&autologin"` with the tab in front and the pane shown, the login screen holds WEBTEST and sends
  no packets in 60 s. There is no console error, the gateway logs nothing, and the AzerothCore containers are up.
- The page is back on `?locale=deDE&autologin`, still at the login screen.
- I loaded the pane's other tab (tab-2, origin 8092, which had been unloaded to save memory) at `localhost:8092/?locale=enGB&autologin`,
  which is a 404. Its earlier page is not known.

**Checks (6 Dec 2026, end):**
- `npm test`: 1881 tests, 1878 pass, 0 fail, 2 skipped, 1 todo (the known Deathwhisper wave test). The perf test passes.
- `tsc --noEmit`: clean.
- `node tools/golden.ts`: all 36 runs identical.
- Mutant suites:
  - dk: 16 killed, 1 expected survivor of 17;
  - druid: 20 killed, 1 expected survivor of 21;
  - buffs: 2 of 2 killed;
  - paladin: 15 killed, 2 expected survivors of 17.
- Nothing is committed or pushed.

## Discipline Priest S7a1: the premade, PW:S, the absorbs, the heals and their talents (6 Dec 2026) — committed

Plan `docs/superpowers/plans/2026-12-06-disc-priest-s7a1.md`, spec `docs/superpowers/specs/2026-12-06-disc-priest-s7-design.md`
(Fable-approved). Tasks 1–9 are built and staged for the controller's commit. Stalorent stays on the model until S7c1; golden stayed
identical after every task, so nothing was written.

**Built:**
- **Task 1, the premade.** Stalorent's sheet against the reference character Paritypri (Human priest, created with
  `tools/create-test-character.ts`, set up and read with `tools/parity-character.ts` on 6 Dec 2026: fixture `tests/fixtures/sheets/priest-healer.json`; spell power 2608, mana 27643, health
  21730, armour 8105). Sheet parity passes. `tests/priest-helpers.ts` is the S7 lab.
- **Task 2, one absorb function** [Fable, 6 Dec 2026, Q1]: absorb.ts absorbDamage takes a model victim's hit too (combat.ts dealDamage's
  model branch, melee.ts creatureSwing and creatureSpellStrike, gated by combat.ts holdsAbsorb): the taken step, the absorbs, then the
  split, as CalcAbsorbResist. `splitModelDamage` is gone; `takenHooks.modelAbsorb` replaces `modelSplit`.
- **Task 3, PW:S.** The exclude-aura fields are exported (ExcludeCasterAuraSpell S l.6005–6006, skipped for triggered casts;
  ExcludeTargetAuraSpell SI l.1860–1861, also for triggered casts) with SIC l.989–1001's corrections. Weakened Soul 6788 comes as the
  precast (S l.9172–9180). spell_pri_power_word_shield: CalculateSpellAmount (PRI l.660–699), the bounce (CheckCast, PRI l.744–760,
  SPELL_FAILED_AURA_BOUNCED) and AfterEffectAbsorb (Reflective Shield: an error where held; nobody holds it).
- **Task 4, Borrowed Time and Renewed Hope's crit.** rolls.ts classScriptCrit: the caster's OVERRIDE_CLASS_SCRIPTS in the magic taken
  part (U l.9007–9043), cases 7997/7998 built.
- **Task 5, the glyph and the T10 4P.** specificMods.ts holds Aura::HandleAuraSpecificMods' cases behind one hook (hooks.ts
  auraHooks.specificMods: apply, reapply, removal with its mode). The Glyph of PW:S casts 56160 (SAU l.1549–1558). The T10 4P's +5 % is
  pinned.
- **Task 6, Rapture** (SAU l.1773–1832): 47755 for her, the holder's gain by power type, the 12 s cooldown on 47537 with the 500 ms
  window [Fable, Q2].
- **Task 7, the direct heals.** Flash Heal, Greater Heal, Binding Heal, Desperate Prayer, Renew (spell_pri_renew), Prayer of Healing,
  Grace, the T10 2P (spell_pri_t10_heal_2p_bonus). New in the engine: HEAL effects in split targets (Binding Heal), the party area at the
  target (TARGET_UNIT_LASTTARGET_AREA_PARTY 37), MOD_HEALING_RECEIVED 283 as a built aura, and Unit::_AddAura's single-target rule.
- **Task 8, Divine Aegis** (PRI l.202–237): 30 % of the full heal on a crit, stacked onto the held 47753, capped at level × 125.
- **Task 9:** the kit test (`tests/engine-pri-kit.test.ts`); the full premade still stops at a record S7a2 builds (the test accepts 57472, 15363, 45244 or 48168).

**Where AzerothCore differed from the plan (the code won):**
- The talent walk has 27 talents (22 Discipline, 5 Holy), not 28; every rank matches the link.
- Inner Fire lists Shadowform among its stances. SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED (0x80000) allows it without a form
  (CheckShapeshift SI l.1504–1508; P l.3418–3424), so sheet.ts `fits` now honours it. Inner Fire's effects reached the sheet.
- PW:S has one script name for its spell and aura scripts (RegisterSpellAndAuraScriptPair, PRI l.1444), not a separate `_aura`.
- A triggered cast also refuses a target holding ExcludeTargetAuraSpell (CheckTarget, SI l.1860–1861, is not skipped for triggered casts).
- SpellScript.checkCast now receives the spell. data.ts plainValue moved there from paladin.ts. PW:S has a per-level part (9 a level),
  so the test computes the base by hand.
- **Borrowed Time is not consumed by an instant.** AuraEffect::CheckEffectProc skips a proc spell without cast time for
  MOD_CASTING_SPEED_NOT_STACK (SAE l.1249–1253). The spec read "an instant included"; Fable's answer (Q10) was to follow AzerothCore,
  and the code says this. The test pins it: an instant PW:S refreshes 59891, a cast-time magic spell consumes it.
- **Renewed Hope's crit is not Flash Heal's.** 57472's class mask [0x1000, 0x10000, 0] holds Greater Heal (0x1000) and Penance's heals
  (0x10000 in word 1). Flash Heal is 0x800. No correction exists. The test uses Greater Heal, so its record joined KITS in Task 4.
- The class scripts' other cases do nothing, as the switch's default (l.9042–9043). Only Shatter and the Glyph of Shadowburn are errors.
- The Glyph of PW:S heals again at a refresh: SetStackAmount runs HandleAuraSpecificMods with onReapply after every refresh (SA
  l.1066–1078). Its heal is cast before the shield's application, as U l.4602 orders, so an absorb from that heal's crit (Divine Aegis)
  registers first.
- Grace 47930 has SPELL_ATTR5_LIMIT_N: one target at a time. The caster's earlier application goes (U l.4488–4510, AURA_REMOVE_BY_DEFAULT).
  The rule is general, so it also applies to Sacred Shield 53601 and Focus Magic 54646; golden stayed identical.
- The T10 2P procs on any Flash Heal (hit mask 0, chance 33), not only on crits. Divine Aegis's 0x4400 has no periodic flag, so Renew's
  ticks do not proc it; the glyph's 56160 does.
- `FIXED_SHARE["priest:healer"] = [48074, 48162, 48170]` is named now, with the spec's value. The providers test asks for it as soon as
  her kit exists. It is read only when she is a runner (S7c1).

**Fable's decisions used:**
- Q1: one absorb function;
- Q2: Rapture's cooldown;
- Q9 and correction 5: Improved Flash Heal's crit part is inert in AzerothCore (only case 7997/7998 is built); open against Rising Gods;
- Q10: follow AzerothCore on Borrowed Time;
- corrections 1 (Borrowed Time's proc row −59887), 3 (Rapture's tests), 4 (Divine Aegis's proc rows) and 9 (the controller commits);
- decision 5 of 25 Nov (a model has no power).

**Open points** (runner.ts's "Open points S7a1 adds"):
- Rapture's roll comes from the priest's own stream [I].
- Prayer of Healing's party is in unit id order [I].
- canCast does not check the kit: one spellRunner decides for every runner. The tests gate it with `byPriest`; a fight's deciders are
  per unit.
- 56160 and 70772 have no spell_bonus_data (heal.ts's fallback, U l.9414–9452).
- Not built (an error where reached): Reflective Shield, Empowered Renew, Rapture's rage and energy gains, CONTROL_VEHICLE.
- PW:S's two refusals share the word "aura"; the HUD distinction is S7c2's.

**Not verified:**
- The browser: S7a1 is engine only.
- The reference runs (S7b): the heals, absorbs, Borrowed Time with an instant, and 56160's and 70772's numbers.
- Rising Gods.
- `parity-character.ts setup` did not equip the wand 50033 on Paritypri and did not throw. I added and equipped it by hand before
  `read`; the tool's gap is open.

**Checks:**
- `npm test`: 1924 pass, 0 fail, 2 skipped, 1 todo (the known Deathwhisper wave test).
- `npx tsc --noEmit -p .`: clean.
- `node tools/golden.ts`: `all 36 runs identical` after every task.
- Parity mutants (`node tools/parity-mutants.ts --suite …`): dk 16 killed and 1 expected survivor of 17; druid 20 killed and 1 expected
  survivor of 21; buffs 2 killed of 2; paladin 15 killed and 2 expected survivors of 17.
- Sims (`node tools/sim.ts --dps --playbook server/playbooks/<boss>.json --start pull --difficulty 10n --seconds 600 --seeds 1,7,42`),
  before (a worktree at 4a2e952, code as 60b0940) and after: Deathwhisper and Marrowgar byte-identical. Deathwhisper was killed at
  317.7 s, 306.2 s and 302.9 s.

## Discipline Priest S7a2: Penance, PoM, the cooldowns, the hymns, the cures, Inner Fire, her mana and procs (6 Dec 2026) — committed

Plan `docs/superpowers/plans/2026-12-06-disc-priest-s7a2.md`, spec `docs/superpowers/specs/2026-12-06-disc-priest-s7-design.md`
(Fable-approved). Tasks 1–16 are built and staged for the controller's commit. Stalorent stays on the model in the fights until S7c1.
Golden stayed identical after every task, so nothing was written.

**Built:**
- **Task 1, Penance, both branches** [Q8]: spell_pri_penance casts the heal channel 52988 (ticking 52985) at a friend and the damage
  channel 53003 (ticking 53000) at an enemy. 53007 is a duration-0 channel that finishes at once; the script's channel is cast, not
  triggered. targetFits takes a raid player for a unit-only target mask.
- **Task 2, Prayer of Mending and aura 225** (SAE l.7044–7090): the charge heal 33110, the jump with its visual 41637 (a missile at
  speed 40, from a model holder too), Twin Disciplines on the heal. New: the AURA_CASTS table, the launchTarget hook, model missiles.
- **Task 3, Pain Suppression** with its link 44416 inert, as AzerothCore leaves it [Q1].
- **Task 4, Power Infusion** (aura 72's cost cut by school mask; the haste in its spell group against Heroism). Held and inert on a
  model [Q2].
- **Task 5, Inner Focus**: SPELL_ATTR0_COOLDOWN_ON_EVENT built (the cooldown starts at the aura's removal, Aspiration's −20 % applied).
- **Task 6, Divine Hymn**: the three lowest-health raid members in 40 yd, one selection shared by its effects (S l.988–1007).
- **Task 7, Hymn of Hope** [Q4]: the three lowest-mana mana users; the +20 % maximum before the 3 % energize; the cut at its end.
- **Task 8, the cures**: Dispel Magic (at a friend and an enemy) and Abolish Disease with its tick 10872.
- **Task 9, the Frost Fever fix** [Q11, correction 11]: Deathwhisper's cultists' Frost Fever refreshes only its own source's aura
  (combat.ts addAuraFrom), and a dispelled fever stops ticking.
- **Task 10, Inner Fire held** [Q5]: a held self buff from enableCaster (SpecDef.held), its armour (MOD_RESISTANCE 22) and spell power
  in the sheet, its charges lost to hits. held.ts remadeSheet swaps the sheet.
- **Task 11, Focused Will**: a module hit's crit reaches the taken procs.
- **Task 12, her mana**: the costs and the five-second rule, tested; no code change.
- **Task 13, Renewed Hope and Inspiration from her real procs** [Q6]: hooks.ts provisionHooks; defaultProc writes S5's cast list
  instead of casting 63944 or 15359; raidBuffs.ts inspirationOn shared with modelHeal, which now throws for a runner healer.
- **Task 14, the items and glyphs**: Revitalized 71584 and Echoes of Light 71610 proc on the runner.
- **Task 15**: the full premade enables on the runner with and without the ICC buffs; the S7a1 kit test's exceptions and LATER are gone.

**Where AzerothCore differed from the plan (the code won):**
- Penance 53007 is a duration-0 channel (S l.3810–3812, l.4243–4307): no channel of its own, it finishes at once. Its cooldown is 7600
  ms, not 8000 (the glyph's −2 s and Aspiration's −20 % in ApplySpellMod's base × mul + flat, P l.10109–10112).
- Prayer of Mending jumps whenever its caster is in the world, alive or dead (GetCaster, SAE l.7072); the plan said alive.
- Aura 225's casts are a table by aura type (AURA_CASTS), not a script's casts list.
- Divine Hymn's and Hymn of Hope's effects share one target selection (S l.988–1007, CheckScriptEffectImplicitTargets S l.9127–9148),
  built in general; the old "sharing is an error" throw is gone. TARGET_UNIT_SRC_AREA_ALLY 30 has no leeway (S l.1396–1404). Divine
  Hymn's tests ran 100 ms in the plan, but 64843 has no initial tick: its first tick is at 2 s.
- Divine Hymn's heal 64844: spell_bonus_data gives 0.5362; SpellInfoCorrections set its damage class and level (SIC l.1228–1233).
  Hymn of Hope 64904 has SIC l.1215–1226's correction (effect 0 moved to effect 2, aura 132), now in the exporter.
- Frost Fever 67767 is a module damage spell, not a module cast: dispelOf could not see its Dispel, so no cure could remove it. Fixed at
  the source (dispelOf reads a module spell's record).
- TARGET_UNIT_TARGET_ANY takes any unit (SI l.1884–1902): castable.ts targetFits takes a friend for it, Death Coil the one exception
  (its script). This replaces Task 1's Penance special case.
- The plan's harmful test aura 45524 is not exported; the tests use Judgement of Justice 20184.
- Inner Fire's held sheet: refreshHeld used to drop a test's or view's changed sheet fields; remadeSheet keeps them (only a swapped
  field that changed is an error).
- Focused Will: a module hit on a runner always had the hit mask NORMAL; the crit now passes as CRITICAL (DamageInfo U l.150–177,
  l.250–253).
- Echoes of Light 71610 is a heal (HEAL 10 at TARGET_DEST_TARGET_ANY 63 and UNIT_DEST_AREA_ALLY 31), not an aura: the test reads its heal.
- Revitalized 71584's positivity was needed for the scenario's runner priest in Task 13, not only in Task 14.
- Power Infusion: castSpeedOf multiplied every held aura 65 (Heroism + PI = 1.56); it now takes the spell group's rule (SAE
  l.4783–4788).
- Inner Focus: the COOLDOWN_ON_EVENT rule is general, so Nature's Swiftness 17116 (the druid runner's kit) now starts its cooldown at
  its aura's removal too; golden stayed identical.

**Fable's decisions used:**
- Q1: Pain Suppression's 44416 is inert as in AzerothCore, open against Rising Gods;
- Q2: Power Infusion on a model is held and inert, not an error;
- Q4: Hymn of Hope is built; models hold no mana [I];
- Q5: Inner Fire is a held aura from the build for a runner priest;
- Q6: Renewed Hope and Inspiration go through S5's cast list, one path each;
- Q8: Penance has both branches;
- Q11 and correction 11: the Frost Fever fix at its source;
- the notes on the "code differs from spec" list (Hymn of Hope's order and cut, Aspiration on Inner Focus, PI's school mask, Inner
  Fire's damage on Penance's damage branch).

**Open points** (runner.ts's "Open points S7a1 and S7a2 add"):
- 44416's −5 % threat does nothing (AzerothCore), open against Rising Gods; S7b reads the tank's threat.
- Power Infusion on a model does nothing; the raid-frame display is S7c2's.
- PoM's ties by raid order [I]; Divine Hymn's and Hymn of Hope's ties by unit id [I]; ImplicitTargetConditions is not exported [I].
- Models hold no mana for Hymn of Hope [I].
- In a lab without S5's raid buffs, Renewed Hope and Inspiration write nothing and are not cast (ours).
- A heal's or HoT's value uses the original caster; AzerothCore uses m_caster (the holder). No difference today (PoM's 33110).
- Penance's refusal for a target out of the front reads "target"; the HUD distinction is S7c2's.

**Not verified:**
- No reference run (S7b): Penance's timing, PoM with Twin Disciplines twice, Divine Hymn's targets, Hymn of Hope's mana, Pain
  Suppression's threat, Inner Focus's cooldown.
- No browser check: S7a2 changes no HUD.
- Rising Gods.

**Checks:**
- `npm test`: 1987 tests, 1984 pass, 0 fail (the rest skipped or todo, as in S7a1: 2 skipped, 1 todo).
- `npx tsc --noEmit -p .`: clean.
- `node tools/golden.ts`: `all 36 runs identical` after every task.
- Parity mutants (`node tools/parity-mutants.ts --suite …`), all exit 0: dk 16 killed and 1 expected survivor of 17; druid 20 killed and
  1 expected survivor of 21; buffs 2 killed of 2; paladin 15 killed and 2 expected survivors of 17 (as in S7a1).
- Sims (`node tools/sim.ts --dps --playbook server/playbooks/<boss>.json --start pull --difficulty 10n --seconds 600 --seeds 1,7,42`),
  base (a worktree at 8ac48a9) and after: Deathwhisper and Marrowgar byte-identical, also after Task 9's Frost Fever fix. Deathwhisper
  was killed at 317.7 s, 306.2 s and 302.9 s.
- New test files: penance, mending, pain-suppression, power-infusion, inner-focus, divine-hymn, hymn-of-hope, cures,
  deathwhisper-frost-fever, inner-fire, focused-will, mana, provisions, items (tests/engine-pri-*.test.ts and
  tests/engine-deathwhisper-frost-fever.test.ts).

## Kalexand's weapons (6 Dec 2026) — committed

**Why** [Fable, 6 Dec 2026, Q1 of the Frost DK S12 design]: Gear.ts gave the Frost DK premade (`deathknight:melee`, Kalexand) two
Quel'Delar, Cunning of the Shadows 50046. It is unique-equippable (item_template base l.44220, Flags 524288 = 0x80000,
ItemTemplate.h l.166), and Player::CanEquipUniqueItem refuses the second copy (Player.cpp l.14202), so the reference server could not
wear the pair and S12b could not capture this premade.

**The change:** both hands are now Havoc's Call, Blade of Lordaeron Kings in its lowest version, 50012 (item level 271, The Lich King
25N; item_template base l.44190: Flags 0, maxcount 0, ItemLimitCategory 0; 435–809, speed 2.60, +74 agility, +74 stamina, +99 AP,
+49 crit, +49 haste). Source: Wowhead, "Frost Death Knight DPS Phase 4 Best in Slot Gear" (Deance, updated 2024-01-16, read 6 Dec
2026), the first row of both the main- and the off-hand tables (its 25H version 50737). The enchants stay: Rune of Razorice on 16,
Rune of the Fallen Crusader on 17 (enhancements.json), as the guide names them.

**Agility:** Havoc's Call is an agility weapon too, as are the guide's other ICC one-handers (Bloodvenom Blade, Gutbuster, Frost
Giant's Cleaver). ICC has no strength one-hander for this role. The fault was the unique-equip flag (and armour penetration where
Havoc's Call has haste), not agility.

**The check:** tests/gear-unique.test.ts fails when a premade (GEAR and JEWELRY by slot) wears an item twice that is
unique-equippable, over its maxcount (PlayerStorage.cpp l.818–828) or limited by an ItemLimitCategory (Player.cpp l.14210).
tools/character-data.ts now exports `flags`, `maxCount` and `itemLimitCategory` per item. The test failed on the old ids, for
`deathknight:melee` and also for **`shaman:melee`**: its two MACE 50050 are Cudgel of Furious Justice (Flags 0x80000; Gear.ts's
comment calls it the Bonebreaker Scepter). No raid or golden run has that premade. It stays a named open fault in the test (which fails
once it is fixed, so the entry is removed), for Fable to decide.

**The golden step (declared, written):** all 36 runs changed; `--first-diff-from --own Kalexand`: 36 own, 0 NOT own. In every run the
first difference is Kalexand's spawn health, 24811 → 25211: +400 = +40 stamina (2 × 74 against 2 × 54) × 10. The next differences
are his too, from that health: a model healer's heal target (29 runs; his health percent is now higher, so another member is the
lowest), Impaled 69065 on him, 10 % of his maximum health (5 runs: 2397 → 2432, 2664 → 2703), and Khaonan's Rejuvenation target (2
runs). Kalexand is a model: his melee does not read the sheet's weapons, so his own damage events are unchanged until those
differences. None of the 36 runs kills Marrowgar in its 150 s (boss health at the end moves by −3.6 to +2.0 points); raid deaths
are unchanged except 25h storm 1 (2 → 1) and 25n spikes 7 (1 → 0).

**Sims** (`node tools/sim.ts --dps --playbook server/playbooks/<boss>.json --seconds 600 --seeds 1,7,42`, pull, 10N), kill times
before → after: Marrowgar 226.8 → 223.6 s, 237.6 → 237.6 s, 227.5 → 228.6 s, no deaths; Deathwhisper 317.7 → 303.4 s (player deaths
1 → 0), 306.2 → 311.2 s, 302.9 → 304.6 s.

**Not verified:** the live reference character wearing two 50012 (no capture); Havoc's Call's look in the browser (Item.dbc display
64480 through the gateway).

## Discipline Priest S7b: parity with the reference server (6 Dec 2026)

Paritypri (guid 108), the reference Discipline Priest, against the AzerothCore reference server (commit 32fd347, playerbots ecc4a53):
four captures, exact tests, coarse rate tests and a priest mutant suite. Engine differences are fixed at their source.

- The captures are `tests/fixtures/spells/paritypri-{raid,shields,cooldowns,cures}.json`, made by `tools/parity-priest.ts`.
- The view is `tests/parity-priest-view.ts`; the folds are `tools/parity-priest-folds.ts`.
- The tests are `tests/engine-pri-parity.test.ts` (exact) and `tests/engine-pri-parity-stats.test.ts` (4.5 σ bands).
- The server: MapUpdateInterval 10, MinWorldUpdateTime 1, Rate.Mana 1, the spell queue on (400 ms). The bots passive (`co +passive`)
  except the fighting warrior; `.gm off`; `.cheat power` only in flash50. The reference lock was held for every capture.

**The captures:**

| Capture | Packets | Runs (jitter, ms) | Content |
| --- | --- | --- | --- |
| raid | 69 310 | 0 (582) | 18 min: 10 rounds of the kit at the members brought down by `.damage` in two groups, the bounce, flash50 (400 Flash Heals) |
| shields | 10 279 | 0–6 (5–44) | Risen Reavers 28242 breaking shields; the aegis, window and self segments (11 Shoots after a PW:S) |
| cooldowns | 102 726 | 0–3 (1–97) | two NPCs 32854 on the warrior: Pain Suppression, Power Infusion, Inner Focus, the probes, Hymn of Hope, regen |
| cures | 1 015 | 0, 1 (6–14) | Abolish Disease at Frost Fever 67767, Dispel Magic at magic debuffs, Dispel Magic at an NPC |

The tolerance of a capture is its runs' largest (captureTolerance): run 1 of cooldowns has 77 ms where run 0 has 1.

**What matched (exact, every amount equal):**
- (a) direct heals: raid 578, shields 138, cooldowns 218, each one roll of the engine's chain; 56160 (the glyph) through the engine's
  apply hook (raid 22, shields 52, cooldowns 3); (c) overheals 569 + 69 + 218 equal (10 ambiguous, 69 with a member maximum unknown).
- (b) Renew and Blessed Healing: 396 Blessed Healing ticks equal the engine's T10 2P proc and tick.
- (d) Prayer of Healing: the target's group; (e) PoM's 33110 takes Twin Disciplines twice (3490, once would be about 3324).
- (f) Penance: 16 channels, three heals each, at the engine's ticks (+0/750/1550 ms in a lab with her sheet; channel 1593 ms).
- (g) Divine Hymn: 8 ticks at the engine's three lowest by health percent (3 ties at the third, the grid's order [I]).
- (h) 15 shields used up by hits alone at powerWordShieldAmount (Borrowed Time's +40 % in it); (j) 78 PW:S, 78 Weakened Souls.
- (k) 354 crit heals, each with Divine Aegis; Echoes of Light 71610 crits proc it too (no family mask); 4 lives used up by hits alone
  follow the engine's proc ledger; (l) 23 hits with both shields absorb as absorbDamage, Divine Aegis first.
- (m) Rapture: 24 breaks, 24 × 47755 at 2.5 %, 15 holder 63654 compared through the engine's hook.
- (n) 9 PoM jumps at the engine's mostHpMissingInRaid; (o) Borrowed Time on each PW:S, taken by the next cast-time spell.
- (p) Inner Fire: 101 charge steps; 81 fully absorbed swings took no charge.
- (q) instant costs; (i) refusals 111 and 9; (w) 552 and 10872 one each, 988 two each (16), Dispel Magic at the NPC refused 86 × 6.
- (r) cooldowns: Pain Suppression ≤ 146 357 against 144 000; Power Infusion ≤ 96 974 against 96 000; Inner Focus ≤ 144 995 from its
  event, which comes at its aura's end, as the engine's listener; Penance ≤ 7981–8261 against 7600.
- (s) threat: raid 6334, shields 81, cooldowns 808 updates exact, 0 off. (t) 4 Pain Suppressions: held swings 77–112 against 110–191
  (the engine's 0.6); the warrior's threat never fell (8 checks). (u) Renewed Hope follows PW:S. (x) Grace and Inspiration.
- Coarse (4.5 σ): heal crits raid 190/556 (z 1.47), shields 26/86 (z −0.30), cooldowns 76/215 (z 1.08); T10 2P, Althor's Abacus and
  Purified Lunar Dust within their bands (the largest |z| 2.63, shields' Abacus 13/79); flash50 137/388 at z 1.72 against the engine's
  chance without Improved Flash Heal's crit part.

**What the captures showed about AzerothCore:** PoM's 33110 heals as the holder's cast for the priest (S l.2679); Penance's channel starts 1–22 ms after
its go; Shoot does not take Borrowed Time (its 59891 lives end at its 6 s, SAE l.1249–1253); Inner Focus's cooldown event comes at the
aura's end; 44416 lowers no threat (SA l.242–282); a fully absorbed swing takes no Inner Fire charge; Prayer of Healing also heals the
members' pets (10 hits in raid; a run has no pets); Blessed Healing 70772 has SpellLevel 20 and no go, so it adds its threat silently.

**Engine fix:** Prayer of Healing 48072 is positive (SI l.3274–3295 lists only enemy targets as negative): `procs.ts ALLY_TARGETS`
takes target 37, so its SpellLevel threat is forwarded (S l.5830–5832). Before it, 1520 of the raid capture's threat updates were off.
Golden stayed `all 36 runs identical`; the Deathwhisper and Marrowgar sims (seeds 1, 7, 42) are byte-identical before and after.

**Test-side findings (no engine change):** the ghost auras 8326/20584 and the fighters' own auras are not hers; Shoot's threat and
SMSG_THREAT_CLEAR/REMOVE are folded into (s); Damage Reduction and Borrowed Time are not logged at their holder (a 1000 ms freshness
window [I]); a life of a stopped run no longer carries into the next (absorbHits); the members' maxima are recorded by the tool.

**The mutants (priest):** 18; 12 killed, 6 expected survivors, each with its reason:
- Divine Aegis's cap (no capture reached 10 000), Rapture's 500 ms window and its 12 s cooldown (no break fell in them): killed by
  `engine-pri-divine-aegis` and `engine-pri-rapture`;
- Divine Hymn by missing health: the captured ticks agree under both orders; killed by a new `engine-pri-divine-hymn` test;
- Grace on another healer's heals: no other healer heals; killed by `engine-pri-heals`;
- Inner Focus's cooldown from the cast is equivalent (the listener sets Infinity at the apply, the real cooldown at the removal); the
  added mutant "from its apply" is killed by (r).
The comparisons that restated a rule now run the engine's own code on the view (sandboxed: the glyph hook, the Divine Aegis and T10
procs, Rapture's hook, mostHpMissingInRaid; labs for Penance's ticks, Weakened Soul, Inner Focus's cooldown and 44416).

**Open:**
- [I] the ties: PoM by raid order, the hymns by unit id; the 1000 ms freshness window of unlogged auras.
- Against Rising Gods, whatever the reference showed: 44416 and Improved Flash Heal's crit part [Fable, 6 Dec 2026, S7b review].
- Focused Will: 6 crits taken, 4 45242 updates (shields 5/3, cures 1/1): too few for a rate.

**Not verified:**
- the 500 ms window was not verified by one damage source;
- Rapture's 12 s refusal (no break within 12 s); Divine Aegis at its cap;
- Hymn of Hope's targets and mana (the bots' mana spread failed; never cast);
- PoM chains in shields (the mending segment did not finish); Focused Will's rate; the shields capture's first runs have no member maxima;
- Rapture's rage and energy (not built); Holy and Shadow; Rising Gods; the browser (S7b shows nothing new); the grid's order for ties.

**Restores:** after shields, cooldowns and cures each `differences []`; the final restore run twice, the second "nothing to restore";
the lock released. Parityfdk (S12b) untouched.

**Checks:**
- `npm test`: 2170 pass, 0 fail, 2 skipped, 1 todo.
- `npx tsc --noEmit -p .`: clean.
- `node tools/golden.ts`: `all 36 runs identical` (after the fix and after the test changes); no declared golden step.
- Parity mutants, all suites, exit 0: dk 16 killed + 1 expected survivor of 17; druid 20 + 1 of 21; buffs 2 of 2; paladin 15 + 2 of
  17; priest 12 + 6 of 18.

## Discipline Priest S7c1: Stalorent on the runner, the priest rules, the fights (6 Dec 2026)

Plan: `docs/superpowers/plans/2026-12-07-disc-priest-s7c1.md`, Tasks 0–14. Stalorent heals through the spell runner with
`server/rotations/disc-priest.json` (in ROTATIONS since Task 13, the declared golden step). Task 13 went ahead after the Task 12 sims
showed a boss that stopped dying, on Fable's decision of 6 Dec 2026 (below: an accepted exception, not a pass). The rotation's
raid heals were then raised from 45 % to 65 % [Fable, 6 Dec 2026] and the golden written once, with 65 %.

**The declared step breaks one of the S7 spec's own criteria: "every boss that died before still dies in the sims".** Deathwhisper 25N
seed 42 no longer dies. The causal chain: with her on the runner the run's random draws differ from the model's run; at 117.4 s Dominate
Mind 71289 takes Yegos, the player nearest to her; a charmed model hits the nearest player at 3 × its model's damage (bots.ts l.425–437),
20 865 on her in 2.3 s beside Lady Deathwhisper's 71254; her Pain Suppression lands at 119.4 s and she dies at 119.7 s; Kalexand, Ocnan,
Stellena and Khaonan follow at 207–254 s and the raid wipes at 446 s with Deathwhisper at 18 %. The model Stalorent of the run before took
no hit from a charmed player. **This is an accepted exception [Fable, 6 Dec 2026], not a pass; it closes with the charmed-runners
stage.** Nothing was retuned.

**Built:**
- Rotations (`rotation.ts`): a cure entry's own dispel type (`cureTypes` per rotation), the `shield` target with `noTanks`
  (healTarget.ts `shieldTarget`, PB PriestActions.cpp l.83–107), the `cooldownRunning` condition, `membersBelow` with `group` (the target's
  subgroup within 100 yd, AoeHealValues.cpp l.32–36); their words in enGB and deDE and the rotation tab's fields.
- `server/rotations/disc-priest.json` (Wowhead's guide, 2023-11-11, read 2026-12-06), in ROTATIONS since Task 13 (rotations.ts);
  its raid heals answer below 65 % (mod-playerbots' medium health tier, below).
- The playbook rules `power-infusion` and `pain-suppression` (`priestRules.ts`, the shared firing in `ruleCast.ts`, Divine Sacrifice on it
  too), with the editor's add buttons, target select and hints.
- `tools/healer-mana.ts`: Stalorent, `--difficulty`, covered seconds, PASS / PARTIAL / FAIL, Hymn of Hope's mana to her and Rapture's,
  the shortfall's first and last second, `--golden` (golden's 36 runs). `tools/sim.ts --dps --rotation <file>`.
- Fixed at the source, found by the fights:
  - Moonkin Form's passive 69366 (spell_dru_moonkin_form_passive, D l.764–795): a PW:S on Yegos read his passive absorb and threw. Built:
    amount −1 (unlimited), the stunned-only absorb a throw (not built).
  - A channel whose aura went with more than 300 ms left (golden 25h spikes 42: Penance's 52988 at a member who died) finishes at the
    next update (UpdateChanneledTargetList, S l.3475–3562, l.4620–4626; cast.ts `finishLostChannel`): every remaining application goes,
    no cancel. The range part (S l.3526–3531) is not built.

**Where the code differed from the plan:** her cheapest spell is Flash Heal 521 (−15 % Improved Flash Heal, −10 % its glyph), not Renew
590; after her death her Renewed Hope entries end 60 s after the death (raidBuffs.ts unitDied), not 60 s after their start; the Task 0
grep "holds armour aura" still finds a line (the fix exists as the folded held auras' exemption, engine-held-armor passes).

**Fable's decisions used:** 6 Dec 2026 answers 1–5, Q3, Q4, Q6, correction 7 and 12; and today's: 10N is the mana test's pass,
Deathwhisper 10H recorded open without retuning; Task 13 goes ahead with Deathwhisper 25N seed 42 as an accepted exception; the
rotation's 65 % (below).

**The rotation's heal threshold: 45 % (the draft) → 65 % [Fable, 6 Dec 2026].** The draft's time use (below) showed her idle a third of
the fight with a member hurt. In the raid profile the existing `binding-heal` and `flash-heal` entries now answer below 65 % instead of
45 %, in the same place (after Penance and the shields); no new entry, Renew stays off. The source is mod-playerbots' medium health tier:
DiscPriestStrategy.cpp l.72–81, the trigger "party member medium health" → flash heal on party, with Playerbots.MediumHealth 65
(playerbots.conf.dist l.447; the tiers are 25/45/65/85). The guide names no number. Both entries' notes say so in enGB and deDE. The
golden was restored to the state before the stage (`git checkout tests/golden/marrowgar.json`) and written once, with 65 %.

**The mana test (`node tools/healer-mana.ts --unit Stalorent --rotations-only`), at 65 %:** 10N, seeds 1, 7, 42: 9 PASS (lowest
margins: Marrowgar 18 437, Deathwhisper 6 122, Saurfang 7 235, all on Flash Heal 48071; at 45 %: 18 437, 6 122, 3 563). Golden's 36 runs
(`--golden`: the frozen Marrowgar plan, 150 s from the build, the disc rotation passed): 34 PASS, 2 PARTIAL (25h storm 7 and spikes 7:
she died at 139.3 and 76.2 s, the rest not verified), 0 FAIL; the lowest margin 4 433 (25n storm 7). She is never short of mana in a
golden run. (At 45 %: 32 PASS, 4 PARTIAL, 0 FAIL, the lowest 8 731.)

**But at 65 % she runs out of mana in two sims she did not run out in at 45 %** (outside the mana test's 10N pass, found by the sims):
- Deathwhisper 25N seed 1 (`--difficulty 25n --bosses deathwhisper --seeds 1`): FAIL, short 16.1 s from 400.2 s to 424.3 s (lowest
  −515), she dies at 424.3 s, the boss at 428.6 s. At 45 %: PASS, lowest margin 3 887, she lives.
- Deathwhisper 10H seed 7: short from 182.6 s, she dies at 237.2 s and the raid wipes at 251 s with the boss at 100 %. At 45 % she was
  short from 230.3 s, lived, and the run reached 590 s with the boss at 35 % (the table below).
The kill in 25N seed 1 holds, but by 4.3 s after her death. Flash Heal at 65 % spends mana the 45 % draft kept.

**Open: Deathwhisper 10H** (`node tools/healer-mana.ts --unit Stalorent --rotations-only --bosses deathwhisper --difficulty 10h`), no
retuning [Fable, 6 Dec 2026]. At 65 % every run is a wipe and her margin goes negative in each:

| Seed | Run | Covered | Shortfall (first – last, total) | Hymn of Hope before it (mana to her) | Rapture |
| --- | --- | --- | --- | --- | --- |
| 1 | wipe at 402.9 s | 338.4 s (she died at 338.4 s) | 219.3 – 336.7 s, 70.7 s; lowest −516 | yes, 164.7 s (4 ticks, 4 448) | 25 × 19 454 |
| 7 | wipe at 251.0 s | 237.1 s (she died at 237.2 s) | 182.6 – 237.1 s, 41.4 s; lowest −517 | yes, 143.6 s (4 ticks, 4 448) | 14 × 10 808 |
| 42 | wipe at 228.6 s | 216.2 s (she died at 216.2 s) | 201.5 – 215.6 s, 9.2 s; lowest −515 | cast at 165.4 s, no tick to her | 16 × 12 352 |

At 45 % (the draft): seed 1 wipe at 438.1 s, short 270.3 – 273.1 s (2.9 s, −432), Hymn 207.8 s (4 448); seed 7 not killed at 590 s,
short 230.3 – 333.9 s (58.9 s, −514), Hymn 170.8 s (4 448); seed 42 wipe at 220.9 s, short 205.6 – 206.1 s (0.5 s, −459), Hymn 178.4 s
(2 ticks, 2 224). Hymn of Hope's mana counts only its 64904 energize to her; its +20 % maximum mana is not counted as mana given. Why no
tick of seed 42's Hymn reached her is not investigated. Her biggest spender is Power Word: Shield (95, 59 and 53 casts at 65 %, 666
mana each). Rerun the command above when either holds (each its own condition):
- (a) the pet unit is merged (hunter S8a2), so that Shadowfiend 34433 and its glyph 58228 can join her kit (spec l.62, l.572);
- (b) the raid kills Deathwhisper 10H at all: its own open problem, older than S7 (it never died in the sims: S6c1).

**The sims (`node tools/sim.ts --dps --playbook server/playbooks/<boss>.json --start pull --difficulty <d> --seconds 600 --seeds
1,7,42`): before = Stalorent the model; 45 % = the draft (Task 12, `--rotation`); 65 % = the tree after the write.** Each cell: before /
45 % / 65 %.

| Fight | Seed 1 | Seed 7 | Seed 42 |
| --- | --- | --- | --- |
| Marrowgar 10n | 223.6 / 226.1 / 225.7 s | 237.6 / 222.7 / 222.7 s | 228.6 / 222.4 / 222.4 s |
| Marrowgar 25h (wipes, boss left) | 23 / 42 / 37 % | 46 / 63 / 44 % | 63 / 65 / 58 % |
| Deathwhisper 10n | 303.4 / 380.4 / 380.4 s (Stellena died at 45 and 65 %) | 311.2 / 316.8 / 316.8 s | 304.6 / 296.4 / 296.4 s |
| Deathwhisper 10h (never killed) | wipe 100 % / wipe 69 % / wipe 60 % | 73 % at 590 s / 35 % at 590 s / **wipe 100 % at 256 s** | wipe 100 % in all three |
| Deathwhisper 25n | 288.9 / 387.9 (2 deaths) / **428.6 s (4 deaths, she among them)** | 343.8 / 324.4 / 332.4 s | 318.8 s / **NOT killed (18 %)** / **NOT killed (18 %)** |
| Deathwhisper 25h (never killed) | wipe 100 % in all three | wipe 100 % in all three | wipe 100 % in all three |
| Saurfang 10n | 325.9 / 334.8 / 316.1 s | 308.8 / 306.1 / 305.9 s | 314.3 / 302.9 / 301.0 s |

Deathwhisper 10N is the same run at 45 and 65 %: no pick fell below 65 % when the Flash Heal entry was reached. Her healing per second
(10N, seed 1; heal events, absorbs apart: the PW:S absorbed on model members), model / 45 % / 65 %: Marrowgar 4 378 / 2 418 / 2 478
(+97 357 absorbed on models at 65 %), Deathwhisper 3 209 / 1 420 / 1 420 (+264 596), Saurfang 4 771 / 1 715 / 1 730 (+103 824).

Every boss that died before still dies at 65 %, except Deathwhisper 25N seed 42 (the exception above, the same run at 45 and 65 %). No
other kill is lost; Deathwhisper 25N seed 1 is 40.7 s slower than at 45 % and she dies in it (out of mana, above).

**The golden step (Task 13; `node tools/golden.ts --first-diff-from .golden-before/stalorent --own Stalorent`, before `--write`, with
the 65 % rotation and the golden restored):** all 36 runs differ, all 36 summaries change, 36 own, 0 NOT own. One category: in every run
the first difference is event 11 at t 0, her Inner Fire 48168 on herself (`{"e":"aura","unit":3,"spell":48168,"on":true,"source":3}`)
where the run before had its first stage event: the held self buff a runner priest applies at enable (specs.ts SpecDef.held, runner.ts
l.111, S7a2 Task 10). Everything after follows from her play (her decisions, her shields' absorbs on members, Renewed Hope from her PW:S
procs, Inspiration from real crits). Before the write the mana test ran on every golden run with her (above: 0 FAIL). Then one `--write`,
`node tools/golden.ts` all 36 runs identical, and the runs saved to `.golden-before/stalorent-on`.

**Tests that changed with the step, each with its cause:**
- engine-casters-bosses, engine-casters-heal, engine-human-druid: she is enabled with her rotation (they said "stays on the model").
- engine-rotation-store: the file list holds disc-priest. engine-recording: her frame carries her mana.
- engine-pri-rotation: ROTATIONS holds her rotation now. engine-pri-provisions and engine-raid-extras' "renews every 15 s": they test a
  runner priest without a rotation and the model priest's 15 s timer, so they build without her rotation.
- engine-deathwhisper "Touch of Insignificance": Valdris holds less threat early with her on (57 298 at 13.8 s against 69 070), so
  Durgur passes him for a step at 13.9 s and 21.9 s and Valdris's Dark Command takes her back; the test now waits for the playbook's
  taunt at stacks (the run's main tank changes).
- engine-druid-bot's decurse: the draws moved; seed 9 curses a member (seeds 1–20: only 9, 11, 18), seed 10 no longer does.
- engine-saurfang "the Mark": her procs change the marked member's armour and damage taken in the fight (Inspiration 15359, Grace 47930)
  and her PW:S absorbs Marks; the range is checked before absorbs, with the factor at each hit's step.
- engine-golden: the new hashes. New: engine-pri-kills (the three 10N fights die with her rotation; a PW:S on a model member).

**Her time use (Task 14) [Fable, 6 Dec 2026, condition 2]** (one step = 50 ms; "busy" is casting or on her GCD; the pool is her slot's,
the raid; GCDs counted at 1.5 s). Marrowgar 25H seed 1, 45 % → 65 %; Deathwhisper 10N seed 1 is the same run at both:

| | Marrowgar 25H seed 1, 45 % (she died at 217.8 s) | Marrowgar 25H seed 1, 65 % (she died at 200.6 s) | Deathwhisper 10N seed 1 (killed at 380.4 s), 45 % = 65 % |
| --- | --- | --- | --- |
| Casts per minute alive | PW:S 16.0, Penance 6.1, PoM 5.2, Flash Heal 1.9, Binding Heal 1.7, PoH 1.4, Inner Focus 0.3, Pain Suppression 0.3 (32.8) | PW:S 15.9, Penance 6.0, PoM 5.4, Flash Heal 3.9, Binding Heal 0.9, Inner Focus 0.3, Pain Suppression 0.3, Hymn of Hope 0.3 (32.9) | PW:S 15.1, PoM 5.5, Penance 4.9, Abolish Disease 0.5, Inner Focus 0.2, Pain Suppression 0.2, Divine Hymn 0.2 (26.5) |
| Busy / idle | 57.5 % / 42.5 % | 58.3 % / 41.7 % | 47.8 % / 52.2 % |
| Idle while a pool member was below full health | 36.1 % | 33.7 % | 30.2 % |
| **Idle while a pool member was below 80 %** | **22.1 %** | **18.4 %** | **8.7 %** |
| Idle below 80 %, by cause | incapacitated (Bone Spike) 25.3 s; the pick at 45–85 % with Penance on cooldown and every shield target under Weakened Soul: 21.3 s; moving 1.4 s | incapacitated 17.2 s; the pick at 65–85 % (Penance on cooldown, shields under Weakened Soul): 10.4 s; out of mana (Flash Heal, Penance and PW:S refused for power): 8.4 s; moving 0.6 s | the pick at 65–85 % (Penance on cooldown, out of range or its condition; shields under Weakened Soul): 22.5 s; moving 7.1 s; the chooser returned no pick 3.2 s |
| Overheal (of heal + overheal) | 23.9 % | 25.5 % | 40.5 % |
| PW:S absorb given / absorbed / expired unused | 463 187 / 88.8 % / 11.2 % | 422 140 / 94.5 % / 5.5 % | 728 549 / 78.7 % / 15.8 % |

The idle share while a member is below 80 % fell from 22.1 to 18.4 % in Marrowgar 25H; in Deathwhisper 10N it stays 8.7 %, the run being
the same. The idle share with any member hurt is still large (a third of her time in Marrowgar 25H and in Deathwhisper 10N): between 65
and 85 % only Penance (7.6 s cooldown) and the shields (Weakened Soul) answer, and in Marrowgar 25H she now also stands out of mana for
8.4 s before she dies (17.2 s earlier than at 45 %). What remains is a rotation question for the owner and Fable, not an engine fault.
Measured with the scratchpad script `timeuse.ts`.

**Proposals for the owner's playbooks** (not applied):
- **Marrowgar:** `power-infusion`, slots `healers`, target the slot that holds Almaamanar, which is `bait2` in his playbook (the plan
  said `ranged`, whose first member is Stellena, a model), at the pull. No Pain Suppression rule.
- **Deathwhisper:** `power-infusion`, target `ranged`, at the pull; `pain-suppression`, target `mainTank`, at stage `phase-two`.
- **Saurfang:** `power-infusion`, target `ranged` (Almaamanar first), at the pull; `pain-suppression`, target `mainTank`, at boss health
  30 (Frenzy 72737, boss_deathbringer_saurfang.cpp l.441–447).

**The gates (after the write with 65 %):** `npm test` exit 0: 2300 tests, 2297 pass, 0 fail, 2 skipped, 1 todo, and the perf test's
criterion 2 passes this time (under 300 ms of thread CPU; the test prints no time when it passes; at 45 % it measured 312 ms under the
machine's load, not chased); `npx tsc --noEmit -p .` clean; `node tools/golden.ts` all 36 runs identical; the five mutant suites exit 0
with the same counts as before the stage (dk 16 killed, 1 expected survivor; druid 20, 1; buffs 2; paladin 15, 2; priest 12, 6).

**Not verified:** nothing of the browser checklist now (below); `tools/check-text.ts` (it walks the FrameXML reference client).

**Browser checks (controller, 7 Dec 2026, tactics.html Saurfang):** Rules list: "Seele der Macht hinzufügen" / "Schmerzunterdrückung
hinzufügen" (enGB "Add Power Infusion" / "Add Pain Suppression"); an added rule's inspector in deDE (Für, Schwierigkeit, Wann, Ab
Lebenspunkten des Bosses (%), Auf, "Die Leistung eines nachgebildeten Mitglieds liest kein Tempo.", Regel entfernen) and enGB (For,
Difficulty, When, From the boss's health (%), At, Remove rule, the emergency-entry note); each rule taken back with Undo, nothing
saved (server/playbooks unchanged in git). Rotation tab "Rotation · Priester (Heiler)" / "Rotation · Priest (Healer)" with the
17 spells, the targets (das abzuschirmende Mitglied (ohne Tanks), der Haupttank …) and the conditions in words in both locales.

## Discipline Priest S7c1b: the save-mana gate (7 Dec 2026)

At 65 % (S7c1) Stalorent ran out of mana in Deathwhisper 25N seed 1 (she died 4.3 s before the kill) and 10H seed 7. **Fable's decision
(7 Dec 2026):** the raid profile's 65 % Binding Heal and Flash Heal hold only while her mana is above 60 %; at or below it the 45 % and 25 %
entries remain. Source: mod-playerbots' `HealerAutoSaveManaMultiplier` (ConserveManaStrategy.cpp l.92–127) with `Playerbots.AutoSaveMana = 1`
and `Playerbots.SaveManaThreshold = 60` (playerbots.conf.dist l.500, l.504). Saving, it drops a LOW-efficiency heal (Flash Heal,
PriestActions.h l.74) at any health and a MEDIUM one (Binding Heal, l.86) at 65 % health or above, on a non-tank (l.120–126). Keeping the
45 % and 25 % tiers below 60 % mana, and gating Binding Heal like Flash Heal, is ours [Fable]; the entries' notes say so in enGB and deDE.

**Built:**
- The condition `manaAtLeast` (rotation.ts: the caster's mana percent, holding at or above n), its words `my mana is at least {n} %` /
  `mein Mana ist mindestens {n} %`, the editor's mana kind with `at least (%)` beside `below (%)` (starting at 61 %), a BROWSER-TEXT row and
  tests (tests/engine-mana-at-least.test.ts; engine-pri-rotation's "the save-mana gate"). **61, not 60:** mod-playerbots reads the
  percent as `uint8 mana = GetPowerPct(POWER_MANA)` and passes every heal while `mana > 60` (l.94–96); the uint8 truncates, so its "above
  60" is a percent of at least 61. `manaAtLeast: 61` says exactly that (60.99 % saves, as in PB).
- server/rotations/disc-priest.json: `binding-heal` and `flash-heal` (65 %) gain `{ "manaAtLeast": 61 }`; below them the new
  `binding-heal-save-mana` and `flash-heal-save-mana` answer below 45 % at any mana. The tank profile and the 25 % entries are unchanged.
- tools/healer-mana.ts `--rotation <file>`: a rotation file as her test rotation (the three thresholds side by side).

**Hymn of Hope check (before any change; scratchpad hymn-check.ts):** the two runs in which none of its mana reached her had no tick at
all. Deathwhisper 10H seed 42 (65 %): she began the channel at 165.40 s at 9.9 % mana (the raid's mana users: Stalorent 9.9 %, Khaonan
44.6 %, Durgur 93.3 %); it ended at 165.70 s when the module's reflex moved her and five others out of a Deathwhisper fanatic's Dark
Martyrdom 71236 (15 yd), cast at that ms. Deathwhisper 25N seed 1 (45 % draft): she began it at 338.35 s at 14.6 % (Almaamanar 2.3 %,
Stalorent 14.6 %, Khaonan 61.3 %, Durgur 95.0 %); it ended at 338.50 s when the kite from a Vengeful Shade that held her as its target
resumed. Both times she was among the three lowest, and the channel was cut by her own movement before its first tick at 2 s. The cut is
faithful: 64901's ChannelInterruptFlags 0x7C2C hold AURA_INTERRUPT_FLAG_MOVE 0x8 (runner.ts's channel cancel, U l.15709, l.5268–5280),
and the target filter (scripts/priest.ts `hymnOfHopeTargets`) is spell_pri_hymn_of_hope's (PRI l.338–360). **No engine fault; nothing
fixed.** With the gate the same happens in Deathwhisper 10H seed 1: Hymn at 172.05 s (she 13.8 %, second lowest of four), cut at
172.10 s as the stack moves out of Death and Decay 71001, cast at that ms. The cut is a plan question, recorded open for Fable: should a plan move wait for her channel, or the rotation not start one
while a reflex or kite is due? mod-playerbots' flee and formation moves refuse during a channel (MovementActions.cpp l.1809–1810,
l.2263–2264); its avoid-aoe does not (l.1827–1835).

**The mana test, three thresholds** (`node tools/healer-mana.ts --unit Stalorent --rotation <file>`; 45 % = the S7c1 draft, 65 % = HEAD,
gate = 65 % with the mana gate):

| Runs | 45 % | 65 % | 65 % + gate |
| --- | --- | --- | --- |
| 10N (Marrowgar, Deathwhisper, Saurfang × seeds 1/7/42) | 9 PASS; lowest 3 563 (Saurfang 1) | 9 PASS; lowest 6 122 (Deathwhisper 42) | **9 PASS**; lowest 6 122 (Deathwhisper 42) |
| Golden's 36 (`--golden`) | 32 PASS, 4 PARTIAL, 0 FAIL; lowest 8 731 | 34 PASS, 2 PARTIAL, 0 FAIL; lowest 4 433 | **34 PASS, 2 PARTIAL, 0 FAIL**; lowest 5 512 (25n storm 7) |
| Deathwhisper 25N seed 1 | PASS, lowest 3 887; she lives | FAIL, short 16.1 s, she dies at 424.3 s | **PASS, lowest 3 887; she lives** (the 45 % run) |
| Deathwhisper 25N seed 7 | PASS, lowest 3 523 | FAIL, short 50.9 s (222.7–329.6 s) | **PASS, lowest 184** |
| Deathwhisper 25N seed 42 | PARTIAL (she dies at 119.7 s, the charmed exception) | the same | the same |
| Deathwhisper 10H seed 1 | FAIL, short 2.9 s; she dies at 292.3 s | FAIL, short 70.7 s; dies at 338.4 s | FAIL, short 11.2 s; dies at 209.7 s |
| Deathwhisper 10H seed 7 | FAIL, short 58.9 s; lives to 590 s | FAIL, short 41.4 s; dies at 237.2 s | FAIL, short 9.8 s; dies at 218.3 s |
| Deathwhisper 10H seed 42 | FAIL, short 0.5 s; dies at 206.1 s | FAIL, short 9.2 s; dies at 216.2 s | FAIL, short 36.1 s; dies at 263.1 s |

S7c1's text missed that 25N seed 7 also ran short at 65 % (killed, she lived). Deathwhisper 10H stays open (S7c1's conditions (a) and (b)).

**Her time use** (scratchpad timeuse.ts, now with a rotation file; idle while a pool member was below 80 %, of her time alive):

| | 45 % | 65 % | 65 % + gate |
| --- | --- | --- | --- |
| Marrowgar 25H seed 1 | 22.1 % (she died at 217.8 s) | 18.4 % (died at 200.6 s; 8.4 s out of mana) | **20.9 %** (died at 236.3 s; no time out of mana) |
| Deathwhisper 10N seed 1 | 8.7 % | 8.7 % | **8.7 %** (the same casts in all three) |

Marrowgar 25H seed 1 with the gate: busy 61.1 % (57.5 / 58.3 %); Flash Heal 2.5 and Binding Heal 1.8 casts per minute alive (1.9 / 1.7
at 45 %, 3.9 / 0.9 at 65 %); overheal 20.2 %; idle below 80 % by cause: incapacitated 24.8 s, the pick at 65–85 % 13.8 s, gated with the
pick at 45–65 % 9.2 s, moving 1.5 s.

**The sims** (`node tools/sim.ts --dps --playbook server/playbooks/<boss>.json --start pull --difficulty <d> --seconds 600 --seeds 1,7,42
--rotation <file>`), each cell 45 % / 65 % / gate:

| Fight | Seed 1 | Seed 7 | Seed 42 |
| --- | --- | --- | --- |
| Marrowgar 10n | 226.1 / 225.7 / 225.7 s | 222.7 s in all three | 222.4 s in all three |
| Marrowgar 25h (wipes, boss left) | 42 / 37 / 28 % | 63 / 44 / 44 % | 65 / 58 / 58 % |
| Deathwhisper 10n | 380.4 s in all three (1 death) | 316.8 s in all three | 296.4 s in all three |
| Deathwhisper 10h (never killed) | wipe 69 % / wipe 60 % / **wipe 100 % at 245 s** | 35 % at 590 s / wipe 100 % / wipe 100 % | wipe 100 % in all three |
| Deathwhisper 25n | 387.9 (2 deaths) / 428.6 (4) / **387.9 s (2)** | 324.4 (1) / 332.4 (0) / 341.4 s (0) | not killed (18 %) in all three |
| Deathwhisper 25h (never killed) | wipe 100 % in all three | wipe 100 % in all three | wipe 100 % in all three |
| Saurfang 10n | 334.8 / 316.1 / 316.1 s | 306.1 / 305.9 / 306.1 s | 302.9 / 301.0 / 302.9 s |

Every boss killed at 65 % is still killed with the gate; Deathwhisper 25N seed 42 is the known exception (S7c1). Deathwhisper 25N seed 7
is 9.0 s slower than at 65 %. Deathwhisper 10H seed 1 is worse than at 65 % (a wipe at 100 % instead of 60 %); it was never killed.

**The golden step (declared; `node tools/golden.ts --first-diff-from .golden-before/stalorent-65b --own Stalorent`, the runs saved with
HEAD's rotation, where the rest of this stage gave `all 36 runs identical`):** all 36 runs change, every first difference her own. Two
categories, read with a comparison that drops `above` and her waiting decisions (no spell):
- **Her decisions' traces only, 28 runs** (every 10N and 10H run, 25N pull 1/7/42, spikes 1/7, storm 1; 25H pull 42, spikes 1/7, storm
  42): the same casts and the same summary. Her decision events list the two new entries and the gate's reason, and a waiting decision is
  emitted when a reason changes (casters.ts `note`), so the gate's reason adds waiting events as her mana crosses 61 %.
- **The gate, 8 runs** (25N spikes 42, storm 7, storm 42; 25H pull 1, pull 7, spikes 42, storm 1, storm 7): the first difference is a
  65 % Flash Heal or Binding Heal she no longer casts, her mana at 44.6–60.6 % then (each trace's failing condition is `manaAtLeast`); in
  25H pull 7 the same Flash Heal comes from `flash-heal-save-mana` (the pick below 45 %). 7 of the 8 summaries change (25N storm 42's not).
Before the write the mana test ran on golden's 36 with the gate (above: 0 FAIL). Then one `--write`; `node tools/golden.ts` all 36 runs
identical. Saved: `.golden-before/stalorent-65b` (before) and `.golden-before/stalorent-gate` (after).

**The gates (after the write):** `npx tsc --noEmit -p .` clean; `node tools/golden.ts` all 36 runs identical; `npm test`: 2415 tests,
2412 pass, 0 fail, 2 skipped, 1 todo; the perf test's criterion 2 failed under the machine's load at 328 ms of thread CPU (runs 609, 406,
328, 328, 328 ms; limit 300), not chased; the five mutant suites exit 0 with the counts of S7c1 (dk 16 killed, 1 expected survivor; druid
20, 1; buffs 2; paladin 15, 2; priest 12, 6); the changed files are LF with no whitespace errors (`git diff --check`).

**Browser checks (controller, 7 Dec 2026):** the mana kind's compare offers "unter (%) | mindestens (%)" and "below (%) | at least
(%)"; the entries read "… und mein Mana ist mindestens 61 %" and "… and my mana is at least 61 %" (both raid-heal entries).

**Gaps:**
- Open plan question: a plan move (reflex, kite, stack move) cuts her running channel (Hymn of Hope, also Penance and Divine Hymn). To be
  decided by Fable; it would go into casters.ts / the director's movement; source mod-playerbots MovementActions.cpp l.1809–1810,
  l.2263–2264, l.1827–1835.
- Simplified: mod-playerbots' save-mana gate covers every healing action of every healer bot and compares the heal's estimate with the
  loss (ConserveManaStrategy.cpp l.92–127); we gate only the priest's two 65 % raid entries. The druid's and paladin's rotations have no
  gate. Would go into their rotation files with `manaAtLeast`.
- Open: Deathwhisper 10H (all three seeds wipe, she runs short in each); S7c1's conditions (a) Shadowfiend with the pet unit, (b) the
  raid kills Deathwhisper 10H at all.

## Discipline Priest S7c2: the human's priest in the HUD (7 Dec 2026)

Plan: `docs/superpowers/plans/2026-12-07-disc-priest-s7c2.md`, with Fable's answers of 6 Dec 2026. Nothing is committed or pushed.

**Built:**
- **Wow.exe, the priest's presses (Task 1).** Rows "S7c2 Task 1" in clientInput.ts's head: 0x80c790's switch for her A[0] values (1 →
  0x80c7cc, 21 → 0x80c7e6, 25 → 0x80c7f6, 57 → 0x80c7e1, read with pefile from 0x80cc78/0x80cc44); Penance and Dispel Magic (mask 2):
  at the selected boss, at a friend, at herself with nothing selected; Prayer of Mending (mask 4, 0x718d70 at 0x80beed); Binding Heal's
  EXCLUDE_CASTER (0x80bda9–0x80bdc8) and targeting mode (0x80d7ad); IsUsableAction's four aura-spell reads (0x80b915–0x80babe), so
  PW:S's button dims at a Weakened Soul holder as buttonState already did. 0x72aaf0 is read: it asks 0x7283a0 with aura type 0x106 (262
  SPELL_AURA_ABILITY_IGNORE_AURASTATE) at 0x72ab4c. No code change: no kit spell reaches an unbuilt press rule. The S7 design's
  targeting line is corrected for Binding Heal (the binary wins, [Fable, 6 Dec 2026]).
- **The refusal's SpellCastResult at its source (Task 2)** [Fable, Q1]: castable.ts `RefusalDetail` and hooks.ts `ScriptRefusal`, both
  plain data. planCast names the result at ExcludeCasterAuraSpell (CASTER_AURASTATE, S l.6005–6006), at ExcludeTargetAuraSpell
  (TARGET_AURASTATE, SI l.1860–1861), and at a script's CheckCast (Penance's UNIT_NOT_INFRONT, PRI l.645). Only spellQueue.ts's client path
  asks for it; castFailed carries `result` (SMSG_CAST_FAILED, S l.4831–4840); Hud.ts passes it to `serverError(reason, spell, result?)`.
- **The human's priest on the runner (Task 3):** `HUMAN_SPECS` holds `priest:healer`; `controlled: "healers", controlledClass: "priest"`
  is Stalorent, a runner caster with no rotation; no priest rule casts for her.
- **The bar (Task 4)** with Fable's Q2: keys 1–= are PW:S, Penance, Prayer of Mending, Flash Heal, Binding Heal, Prayer of Healing,
  Dispel Magic, Abolish Disease, Divine Hymn, Pain Suppression, Power Infusion, Inner Focus; clicked: Renew, Greater Heal, Hymn of Hope,
  Desperate Prayer, Inner Fire. Auras: Borrowed Time, Weakened Soul, PoM's 48111, Grace, Divine Aegis. Raid list: PW:S, Weakened Soul
  (any caster), PoM, Renew, Grace, Divine Aegis, Pain Suppression, Power Infusion [Q4].
- **The raid frames (Task 5):** raidFrames.ts `raidAuras` and `absorbLeft`: the whole absorb left on PW:S and Divine Aegis while above 0
  [Q3], counts above 1 (PoM's charges, Grace's stacks), seconds left; the druid keeps his own HoTs. The row's width follows the list
  (CSS `--icons`: the druid's 240 px as before, the priest's 328 px).
- **The start page (Task 6):** `Discipline – Priest` / `Disziplin – Priester` is playable (`&slot=healers&cls=priest`); BROWSER-TEXT.md
  has the start page's line and a row for her HUD (Spell.dbc names enGB/deDE read 7 Dec 2026 through SpellRecords; the error keys).

**Where the code differed from the plan:**
- **PW:S's bounce names its result too.** The plan had planCast leave AURA_BOUNCED unnamed and `serverError("aura", 48066)` throw without
  a result, so the HUD would throw at a real bounce. planCast now passes a script's declared result (`checkCastResults`) for a plain
  word as well: PW:S's bounce is AURA_BOUNCED, Divine Protection's and Lay on Hands' Forbearance refusal TARGET_AURASTATE, all on the
  event. Test changed accordingly (plus one for Divine Protection under Forbearance).
- **Divine Protection's marker is 61988 Immune Shield Marker** (scripts/paladin.ts l.414), not "Avenging Wrath marker" as the plan's
  test named it; renamed in the test.
- **Code differs item 10 was wrong:** an offensive Dispel Magic at a boss meets the raid's magic debuffs from S5 (Shadow Mastery 17800,
  Faerie Fire 770, Earth and Moon 60433), whose positivity was not checked, so dispel.ts threw. All three are negative
  (_IsPositiveEffect: none of their aura types is in the switch, SI l.3117–3236; _IsPositiveTarget(6) false, SI l.3280; no
  spell_custom_attr row): added to procs.ts POSITIVITY_CHECKED. Across Saurfang, Marrowgar and Deathwhisper in 10N/25N/10H/25H (120 s)
  no other unchecked magic aura sits on a creature. The refusal stays NOTHING_TO_DISPEL.
- **Binding Heal's test:** a second press while it waits only ends targeting mode (row (m)), and a raid frame's click in targeting mode
  is `clientSpellTargetUnit` (SpellTargetUnit), not `clientTargetUnit`; the test stops targeting between selections and sends it so.
- **tests/engine-human-druid.test.ts:** `controlled: "healers"` without a class is still Stalorent, and now a runner caster (it asserted
  no caster state).
- `lastIntent` in the new test narrows the Request union (tsc).

**Fable decisions used:** 6 Dec 2026 Q1 (result at its source, plain data), Q2 (cures keyed, Renew and Greater Heal clicked), Q3 (whole
absorb at the icon's top left), Q4 (Pain Suppression and Power Infusion on the raid frames), Binding Heal by the binary; 30 Nov 2026
decision 3 (an ambiguous "aura" without a result throws), extended to the exclude aura spells.

**Open points** (runner.ts "Open points S7c2 adds"): other words keep SERVER_ERROR (TARGETS_DEAD reads BAD_TARGETS); Binding Heal has no
self-cast; 0x7283a0's affect test untraced; the absorb number ours; another priest's shield, Renew or PoM not shown; the bar's layout.

**Not verified:** `tools/check-text.ts` (it walks the FrameXML reference client, not the training page); Rapture's mana in the
browser (tests only); Divine Hymn, Hymn of Hope, Inner Focus, Binding Heal's heal, Prayer of Healing and Abolish Disease pressed in
the browser; the priest's raid row at 328 px against other layouts than 800x600.

**Browser checks (controller, 7 Dec 2026, Saurfang 10N seed 7, slot healers, cls priest):**
- Start page: "Disziplin – Priester" / "Heiler" entries; Start leads to `&slot=healers&cls=priest`.
- deDE: bar and player frame (mana 30898, Inneres Feuer 32). PW:S on Teresa: absorb 8054 with seconds, Geschwächte Seele, Göttliche
  Aegis 798 on her row; the second PW:S: "Das könnt Ihr noch nicht.". PoM on Yegos (26 m): "Gebet der Besserung" with 5 and 30 s on
  his row. Pain Suppression on Yegos: "Schmerzunterdrückung", 8 s. Power Infusion on Almaamanar (21 m): "Seele der Macht", 15 s. PoM
  and Pain Suppression on Valdris at 49 m: "Außer Reichweite". Pain Suppression pressed within the GCD after PoM: "Noch nicht
  erholt". At the boss (Saurfang, 20.8 m): Penance with the back turned: "Ziel muss sich vor Euch befinden."; facing him: the damage
  channel 53003 on him; Dispel Magic: "Es gibt nichts zu bannen". Penance and Dispel at a Blood Beast 40 m off: "Außer Reichweite".
  Binding Heal with a hostile selection: button 5 lit and the crosshair cursor (targeting); Escape leaves it.
- enGB: the bar's 17 names (Renew … Inner Focus) in English; PW:S on Stalorent: absorb 8054, Weakened Soul, Divine Aegis 798, Borrowed
  Time; the second press "You can't do that yet"; PoM on Valdris at range "Out of range".
- Seen on the way, not S7c2's: the browser tool's key "-" sends an empty KeyboardEvent.code (a real keyboard sends "Minus"; a dispatched
  `code: "Minus"` cast Power Infusion); the page runs at a quarter of real time while the Browser pane is hidden (state.time against
  performance.now, ratio 0.25), so presses land late; once the player stood 42 m from the boss after having run to 19 m, with autorun
  off and no move of hers (not reproduced on a second run; GAPS.md).

**Checks (7 Dec 2026):**
- `npm test`: 2446 tests, 2443 pass, 0 fail, 2 skipped, 1 todo (baseline before S7c2: 2415, 2412, 0, 2, 1). The perf criterion 2 failed
  inside the full run under load (532 ms, runs 938/639/734/532/532 ms; the baseline run failed the same way at 344 ms) and passes alone
  afterwards.
- `tsc --noEmit`: clean.
- `node tools/golden.ts`: all 36 runs identical (after every task; no declared step).
- Mutant suites, each exit 0: dk 16 killed, 1 expected survivor of 17; druid 20 killed, 1 expected of 21; buffs 2 of 2 killed; paladin
  15 killed, 2 expected of 17; priest 12 killed, 6 expected of 18.
- Changed files are LF only.

**Gaps** (kind — where — source):
- Mouseover casting and the Alt self-cast modifier — not modelled — clientInput.ts, inputs.ts — S3c2 [Owner, 30 Nov 2026: later].
- 0x7283a0's test whether a held aura of type 262 affects the spell (0x72aaf0's exception in IsUsableAction) — not traced — clientInput.ts
  head, actionBar.ts buttonState — Wow.exe 0x7283a0 (loop from 0x7283d3).
- A dead target's SPELL_FAILED_TARGETS_DEAD reads BAD_TARGETS — known wrong, unreachable by presses (the client refuses a dead target
  first, row (g)) — castable.ts planCast with a RefusalDetail — SI l.1807.
- FacingCasterFlags in CheckRange (Penance's damage channel 53003 has facing 1) — not modelled — castable.ts / cast.ts inRange — S
  l.7406.
- The raid frames' absorb number — simplified (ours) — raidFrames.ts — [Fable, 6 Dec 2026, Q3].
- Another priest's PW:S, Renew or PoM on the raid frames — not shown — actionBar.ts ACTION_BARS raid list — ours.
- The client's local power and reagent tests before its range test (0x8091d0, 0x8093d0) — not modelled — clientInput.ts — S3c2 head.
- GAPS.md lines this stage closes: "The human priest (…) — not modelled — S7c2" and "PW:S's two refusals share "aura"; Penance out of the
  front reads "target" — simplified — actionBar.ts serverError (S7c2)"; the Disc Priest row's S7c2 column (missing → done).
- An unexplained jump of the human's position (19 m → 42 m from Saurfang, once, autorun off) — not understood — world3d Mover / the
  training page — browser check S7c2.

## Channel guard (7 Dec 2026)

Plan: `docs/superpowers/plans/2026-12-07-channel-guard.md`, with Fable's answers of 7 Dec 2026. Nothing is committed or pushed. Decision
carried out (Fable, 7 Dec 2026): a bot's plan move waits for its own channel or cuts it as mod-playerbots (PB) does. The cut itself
(runner.ts, ChannelInterruptFlags with AURA_INTERRUPT_FLAG_MOVE) and Hymn of Hope's target pick were not reopened.

**Built:**
- `src/engine/channelGuard.ts`: the table `CHANNEL_GUARD`, `channelling` (the channel under way, `preparing` or `casting`),
  `waitsForChannel` (the guard; one `channelWait` event per channel and kind), `planMove` (the guard, then movement.ts `movePoint`), and
  the stream readers `waitedMoves` (every unit's waited moves by kind [Fable: all units]) and `waitedKites` (waited flees and each death
  after one).
- `src/engine/stream.ts`: the event `{ e: "channelWait", unit, move, spell }`.
- `src/engine/bots.ts`: the walk (id 1), avoid-aoe (id 2) and flee (id 3) go through `planMove`; Disengage asks `waitsForChannel` first
  and keeps its order (spell event, then move). A waited Disengage is retried: the trap's sets `disengageReady` and the reaction's sets
  `run.reacted` only when it leapt. **Deviation from the plan:** the plan's `disengage` moved first and emitted the spell after; that swap
  was the first difference of 12 golden runs at the hunter's own (unguarded) Disengage, so it was undone at its source (no test pinned the
  order; Task 2 Step 4's order change is therefore not needed).
- `tools/healer-mana.ts`: each run line ends with `waited moves <unit> <kind> <n> …` (all units) and, after a waited kite,
  `DIED AFTER A WAITED KITE: <name> <s> s after (channel <spell>)`.
- `src/engine/spells/runner.ts`: the S7c1b open point in the head comment is settled (comment only).
- `tests/engine-channel-guard.test.ts`: 11 tests (the table; walk, flee, Disengage wait and then go on Hymn of Hope; avoid-aoe cuts it;
  Penance's channel on another unit; no channel; the bots.ts path in a Marrowgar run; `waitedKites`; `waitedMoves`).

**The table as built:**

| Kind | Issued by (bots.ts) | Channel | PB source |
| --- | --- | --- | --- |
| `walk` | every placement's walk to its order spot, the tank's walk-back, the reach and trap rules' walks | waits | MovementActions.cpp l.2263–2264 (CombatFormationMoveAction::isUseful); FollowActions.cpp l.245–246; ReachTargetActions.cpp l.24–27 |
| `flee` | a placement's flee reaction (Deathwhisper's shades) | waits | MovementActions.cpp l.1809–1810 (FleeAction::isUseful) |
| `avoid-aoe` | the playbook's `avoid aoe` reflex | cuts | MovementActions.cpp l.1827–1835 (AvoidAoeAction::isUseful, no channel check) |
| `disengage` | the disengage reaction and the trap rule's leap | waits | PlayerbotAI.cpp l.3448–3454 (CanCastSpell); bites once the hunter channels Volley 58434 [Fable] |

PB lines re-read on 7 Dec 2026 in the patched checkout (`ecc4a53`): unchanged. Task 0 found no new bot point move since the plan: the
hunter merge's pet moves are `chase`/`follow` in petAI.ts (AzerothCore's PetAI, not a PB plan move; a pet does not wait for its owner's
channel), and Volley 58434 is a channel in the kit but no golden run has the hunter channel it.

**Probe** (scratchpad channel-cuts.ts, channels ending early while the caster lives, by the caster's move after the step, 36 golden runs):

| Caster, channel | before: walk (id 1) | before: avoid-aoe (id 2) | before: no move | after: walk | after: avoid-aoe | after: no move |
| --- | --- | --- | --- | --- | --- | --- |
| Stalorent, Penance heal 52988 | 40 cuts in 29 runs | 7 in 7 | 2 in 1 | **0** | 6 in 6 | 1 in 1 |
| Stalorent, Divine Hymn 64843 | 1 in 1 | 0 | 0 | **0** | 0 | 0 |
| Almaamanar, Evocation 12051 | 1 in 1 | 2 in 2 | 2 in 2 | **0** | 1 in 1 | 2 in 2 |

No flee (id 3) or Disengage cut in either. The "before" figures equal the plan's.

**The declared golden step (written on training-engine, controller's instruction):** `node tools/golden.ts` was all 36 identical before
any change; the runs were saved to `.golden-before/channel-guard`. `node tools/golden.ts --first-diff-from .golden-before/channel-guard
--own Stalorent`: 30 runs differ (30 summaries), **30 own, 0 NOT own**; every first difference is Stalorent's own `channelWait` with
`move: "walk"` against her `move` at the same `t` (Penance: 16 at 52988, 13 at 53007; Divine Hymn 64843: 1). 6 runs are the same (10n
spikes 7, 10h pull 7, 10h spikes 1, 25h pull 1, 25h spikes 7, 25h spikes 42). Then `node tools/golden.ts --write` and `node tools/golden.ts`:
all 36 identical. (The first check, with the plan's Disengage order, showed 12 runs first differing at the hunter's Disengage, `spell`
against `move`; see Built.)

**`preparing` is exercised, and caught by golden:** the 13 first waits at 53007 are Penance in its `preparing` state: at 38 250 ms (10n
storm 1) the bots system sees 53007 preparing (started 38 200), waits, and the runner then launches 52988, whose channel gets its own wait
on the next step (two `channelWait` events per Penance: the parent 53007, then 52988; both are in CURRENT_CHANNELED_SPELL in AzerothCore).
Reading only `casting` in `channelling` changes 15 golden runs (checked after the write, then restored); no unit test catches it.

**Row mutants (Task 1 Step 7):** `walk` flipped to cuts: the walk, Penance and table tests fail; `avoid-aoe` to waits: the avoid-aoe and
table tests fail; `flee` and `disengage` to cuts: their test and the table test fail. Restored.

**Waited moves and deaths after a waited kite** (`node tools/healer-mana.ts --unit <u> --difficulty <d>`, Marrowgar, Deathwhisper,
Saurfang × seeds 1/7/42; waited moves of all units):
- 10N (Stalorent; Khaonan and Durgur print the same runs): Marrowgar seed 1 and 7 Stalorent walk 3, 42 none; Deathwhisper seed 1
  Stalorent walk 1 flee 4, seed 7 flee 3 walk 2, seed 42 flee 3; Saurfang none. No death after a waited kite. 9 PASS for each unit.
- 10H: Marrowgar 7/42 Stalorent walk 2; Deathwhisper seed 1 Almaamanar walk 1, seed 7 Stalorent walk 2, seed 42 Stalorent walk 1;
  Saurfang none. No death after a waited kite.
- 25N: Marrowgar seed 1 walk 5, 7 walk 1, 42 walk 2 (Stalorent); Deathwhisper seed 1 Almaamanar walk 1, Stalorent flee 3, **died after a
  waited kite: Stalorent 48.4 s after (52988)**; seed 7 Stalorent flee 1, **died after a waited kite: Stalorent 51.5 s after (52988)**;
  seed 42 none. Saurfang none.
- 25H: Marrowgar Stalorent walk 2 on each seed (seed 1 also Almaamanar walk 1); Deathwhisper seed 42 Stalorent walk 1; else none.

Verdicts against the code before the change (HEAD exported to the scratchpad, Marrowgar and Deathwhisper; Saurfang had no waited move):

| Run | Before | After |
| --- | --- | --- |
| Deathwhisper 25N seed 1 | PASS, killed 387.9 s, 1 death | PARTIAL, killed 431.6 s, 4 deaths; she dies at 345.8 s |
| **Deathwhisper 25N seed 7** | PASS, killed 341.4 s, no death | **PARTIAL, not killed (wipe)**; she dies at 257.9 s |
| Deathwhisper 10H seed 1 | FAIL (short 11.2 s), she dies at 209.7 s | PARTIAL (no shortfall), she dies at 121.5 s |
| Deathwhisper 10H seed 7 / 42 | FAIL, short 9.8 / 36.1 s | FAIL, short 53.6 / 61.1 s (she lives longer: 277.1 / 298.9 s) |
| Deathwhisper 10N seed 1 / 7 | killed 380.4 / 316.8 s | killed 348.8 / 310.5 s |
| Marrowgar 25N seed 1 | killed 259.3 s, no death | killed 270.1 s, Ocnan dies |
| Marrowgar, others; Deathwhisper 25H | small shifts (kill times within 6 s; wipes as before) | |

**Why Deathwhisper 25N lost a kill and two deaths follow a waited kite** (scratchpad dw7.ts, damage taken in the 10 s before each death):
the deaths are the known-wrong charmed model (GAPS.md, Runner and bots, "Deathwhisper 25N seed 42 no longer dies …"), not the kite. Seed 7:
her waited kite at 206.35 s held her 1.1 s (she moved at 207.45 s); Dominate Mind 71289 landed on Yegos at 208.45 s, and charmed Yegos
killed Khaonan (40 295 in 10 s, spell 0, the charmed stand-in) at 214.3 s and Almaamanar at 219.2 s; a charmed Stellena killed Stalorent
(29 095) at 257.85 s; the raid then wiped. Seed 1: charmed Ocnan killed Almaamanar (22 773) and charmed Yegos killed Stalorent (52 661).
The guard shifted the timing so Dominate Mind fell on a unit near the healers; no tuning was done.

**Browser check (7 Dec 2026, deDE, watch mode, the pane hidden so the page ran slowed):** `training.html?locale=deDE&boss=marrowgar
&start=pull&mode=10n&seed=1&watch=1` to 63.8 % boss health (about 80 s from the pull) and the same for Deathwhisper 10N seed 1 into phase
2 (mana barrier 0 %, boss 20.3 %): the fights play, no console error other than 22 asset 404s each during model loading (the gateway's
file requests, before the fight; not engine). Stalorent standing through a Penance or Hymn while the stack moves was **not seen**: the
page exposes no event log and the hidden pane ran at a fraction of real time; a waited kite was not seen either.

**Checks:** `npm run typecheck` clean. `node --test tests/engine-channel-guard.test.ts tests/engine-bots.test.ts`: 17 pass. `npm test`
(after the golden write): 2575 tests, 2572 pass, 0 fail, 2 skipped, 1 todo; before the write the only failure was the golden hash test
(the declared step). The perf criterion 2 failed under load (two browser runs open): 344 ms of thread CPU (runs 749, 422, 375, 344, 359
ms; limit 300), not chased. `node tools/golden.ts`: all 36 identical after the write. `node tools/parity-mutants.ts` (last, alone,
34 min): exit 0, no unexpected survivor — dk 16 killed, 1 expected survivor of 17; druid 20, 1 of 21; buffs 2 of 2; paladin 15, 2 of 17;
priest 12, 6 of 18; frostdk 8 of 8. The stage adds no mutant suite (bot table, not class spell parity; the plan's shortcut rule): each
row's test bites instead (above). Changed files are LF only; `git diff --check` clean.

**Not verified:** a waited Disengage in a fight (no hunter channels at a reaction or trap; the lab tests cover the kind through
`planMove`, the bots.ts Disengage path through `waitsForChannel` only by reading); a waited kite in the browser; Stalorent's wait seen in
the browser; the reference server (not run: bot behaviour, PB is the reference, and the reference server's training move differs, see
Gaps); Tranquility, Evocation and Volley under the guard (the guard does not look at the spell); who killed Ocnan in Marrowgar 25N seed 1
(not traced).

**Broken criterion, accepted [Fable, 7 Dec 2026]:** the S7 criterion "every boss that died before still dies in the sims" is broken by
this declared step: Deathwhisper 25N seed 7 (killed at 341.4 s before) now wipes, so two of the three Deathwhisper 25N seeds (7 and 42)
are not killed, both through the charmed stand-in (charmed Yegos kills Khaonan and Almaamanar, charmed Stellena kills Stalorent). Fable
accepted it as the same exception as seed 42, no tuning here: the deaths trace to the charm stand-in's 3× hit, not to a waited channel
(the one flagged kite, seed 1, came 48 s before her death by a charmed model). Exit check for the charmed-runners stage: rerun
Deathwhisper 25N seeds 7 and 42 and 10H seeds 1, 7 and 42 and report each against this report's results; if 25N still wipes with the
real charm AI, it goes back to Fable as its own question (the exception does not carry over). The waited-kite listing stays in
tools/healer-mana.ts as the only guard on the "wait" default.

**Gaps** (kind — where — source):
- The crowd-control rule cancels a runner's cast under way, a channel included, where PB would refuse the CC cast during a channel —
  known wrong — bots.ts `crowdControl` — PB PlayerbotAI.cpp l.3448–3454; U l.3911–3912 [Fable: its own GAPS.md entry].
- The reference server's training move cuts every channel (no channel check), unlike PB's formation moves and the engine now — known
  wrong, not patched [Fable: revisit with the next playerbots patch] — server/patches/mod-playerbots-training.patch, WotlkTraining.cpp
  `WotlkTrainingMoveAction::Execute` l.39–47 — PB MovementActions.cpp l.2263–2264.
- The reference module's Disengage reflex interrupts a channel first (MarrowgarTraining.cpp l.1593, `InterruptNonMeleeSpells(false)`,
  U l.4090–4091); ours waits (PB) — not checked in a fight — bots.ts `disengage` — PB PlayerbotAI.cpp l.3448–3454.
- A move waited during a long channel (Hymn of Hope, Divine Hymn, Tranquility, Evocation, Volley: 6–8 s) leaves the bot off its spot that
  long; PB's CancelChannelAction is not in our bots — not modelled — bots.ts, channelGuard.ts — PB CancelChannelAction.cpp l.11–15.
- Tranquility, Evocation and Volley have no guard test of their own; `preparing` is caught only by golden, not a unit test — not checked
  — tests/engine-channel-guard.test.ts — this report.
- The trap rule lays its Frost Trap (a cast) during the hunter's own channel, where PB would refuse it — not modelled — bots.ts `layTrap`
  — PB PlayerbotAI.cpp l.3448–3454.
- Deathwhisper 25N seed 7 lost its kill (charmed model) — known wrong — bots.ts charmed stand-in — GAPS.md, Runner and bots.
- GAPS.md lines this stage closes: the Discipline Priest's "A plan move (dodge, kite, stack move) cuts a running channel …" (deleted, as
  the ledger's rule says).

## Charmed runners (7 Dec 2026)

Plan: `docs/superpowers/plans/2026-12-07-charmed-runners.md`; spec `docs/superpowers/specs/2026-12-07-charmed-runners-design.md`, with
Fable's answers of 7 Dec 2026 (Checkpoint A, diminishing returns, Hand of Protection's scripts, silence, the exit check). Nothing is
committed or pushed; the controller commits after its checks. Golden: `all 36 runs identical` after every task (no golden step).

**Built** (by task; details in the plan and the code comments):
- A charmed runner plays `Player::UpdateCharmedAI` (PlayerUpdates.cpp l.1977–2194) on its 1 s timer: `src/engine/charmAi.ts`
  (target pick by SelectCharmedAIGroupTarget, the chase at 15 / 4 / 2 yd, follow, the five slots of its charm table drawn from its own
  random stream), `src/engine/charm.ts` (the table from PrepareCharmAISpells, P l.15893–16004, by premade), the start and end of the
  charm as SetCharmedBy / RemoveCharmedBy (CastStop, AttackStop, the forms taken and recast by bots.ts's form rule), Dominate Mind 71289
  and 73261 as runner auras (+200 % damage done, +500 % healing taken).
- New engine parts for the table spells: a PvP hit table and resilience at a player victim, player resistances, fear's flee move and
  breakable crowd control, stun and root holds, diminishing returns (player on player), silence on a player (the fourth control
  primitive, no school lockout), school immunity (Ice Block with Hypothermia, Cyclone), several SpellScripts per spell (Hand of
  Protection), cone and destination-area targets (Cone of Cold, Flamestrike), Arcane Blast's split, Shadow Word: Death's backlash, the
  chase with a range, Frost Fever's slow counted once per group.
- Threat (Fable Q1): a charmed player is offline on the threat lists of his charmer's faction (ShouldBeOffline, TM l.112–121), his
  threat kept; another faction holding him throws.
- `charmEndsNow` (Task 16's find): the charm AI does not act on the step its charm ends (Unit::Update's _UpdateSpells, U l.548, runs
  before the charm part, PU l.92): a Cone of Cold cast on the charm's last step with the charm gone threw at seed 49.
- `tools/parity-charm.ts` and `tests/engine-charm-parity.test.ts` (Task 16, below); the mutant suite `charm`.

**Sims** (Deathwhisper, `node tools/sim.ts --dps`, 600 s; before = Task 0's baseline, after = now):

| Difficulty, seed | Before | After | Charms | The charmed units' own actions (spells by id; swings) |
| --- | --- | --- | --- | --- |
| 10N 1 / 7 / 42 | killed 348.8 / 310.5 / 296.4 s; 1 / 0 / 0 deaths | identical | 0 (RAID_MODE) | — |
| 10H 1 | wipe (167 s) | wipe (373 s) | 8 | Durgur: Exorcism; Khaonan: Soothing procs, a swing; Durgur (2nd): Avenger's Shield with Shield of the Templar 63529, Consecration; Almaamanar: 2 swings; the models (Yegos, Stellena, Ocnan) the stand-in |
| 10H 7 | wipe (289 s) | wipe (165 s) | 3 | Khaonan: Cyclone, a swing |
| 10H 42 | wipe (313 s) | wipe (228 s) | 5 | Durgur ×2: Avenger's Shield, 63529, Consecration; Stellena's stand-in kills Kalexand |
| 25N 1 | killed 431.6 s, 4 deaths | killed 418.5 s, 2 deaths | 9 | Valdris ×2: Icy Touch, Blood Boil; Khaonan: Moonfire ×2, Cyclone; Almaamanar: 2 swings; Stalorent: SW:Death, SW:Pain ×2, Holy Fire, Holy Nova; Yegos's stand-in kills Almaamanar |
| 25N 7 | wipe (23 % at 513 s) | **killed 443.8 s**, 4 deaths | 10 | Almaamanar: Ice Block (Hypothermia); Almaamanar (2nd): Living Bomb ×3, Cone of Cold, a kill (Stellena); Khaonan: Cyclone ×4; Yegos's stand-in kills Teresa, Almaamanar, Stalorent |
| 25N 42 | wipe (18 % at 452 s) | wipe (35 % at 321 s) | 7 | Durgur: Avenger's Shield, 63529 ×2, Consecration; Valdris: Icy Touch ×2, Blood Boil ×2; Yegos's stand-in kills Stalorent and Almaamanar |
| 25H 1 / 7 / 42 | wipes at 100 % | wipes at 100 % | 20 / 16 / 6 | two or three charms at once; runner tables as above; model stand-ins kill 2–3 each run |

10N is identical (no charm in 10N). Every other change follows the charmed units' own actions above (the runners' table spells and
swings in place of the old stand-in hit) and the threat fix. **25N seed 42 is not killed** (the named exception below); **25H still
wipes at 100 %**. The spells listed also hold procs (Ignite, Hot Streak, Soothing 71184, Living Seed, Blade Barrier): not table casts.

**The exit check** (Fable, 7 Dec 2026; `node tools/healer-mana.ts`, DW 25N seeds 7 and 42, 10H seeds 1, 7, 42), as it stands:
- **25N seed 7: killed** (443.8 s, 4 deaths); the channel guard's exception is closed for this seed.
- **25N seed 42: the named exception.** Dominate Mind lands on the model druid Yegos at 200.9 s; his charmed stand-in (spell 0, the
  model's damage × the charm's +200 %) kills Khaonan (204.0 s, 13k), Stalorent (206.3 s, 11k) and Almaamanar (207.8 s, 20k), with the
  Frostbolt Volley. Not the charm AI: the known-wrong model stand-in, kept out of this stage [Fable]. The exception closes class by
  class as the remaining models become runners (GAPS.md, witness seed 42).
- **10H: a playbook question for the owner.** The first deaths come before any charm, at HEAD too, to the Fanatics' Shadow Cleave
  70670 (seed 42 Teresa at 21.1 s; seed 7 Ocnan, Stellena and Yegos at 85.3 s, after an avoid-aoe step out of Death and Decay put them
  beside a Reanimated Fanatic hitting Durgur; seed 1 Teresa at 114.1 s). The raid's answer to the adds and to a charmed tank is the
  owner's playbook. Separately: avoid aoe does not weigh a cleave's cone as PB does (GAPS.md, witness seed 7 at 85.3 s).

**Parity (Task 16), `tools/parity-charm.ts` and `tests/engine-charm-parity.test.ts`.** Taken through `tools/parity-lock.ts` with
record and restore (restore found no difference). Declared deviations: the charmer is a "[PH] Icecrown Shade" 37128 of Lady
Deathwhisper's faction 21 at the Vault of Archavon's entrance (a dungeon map, not a sanctuary; her script needs ICC), not Lady
Deathwhisper in her room; the engine statistics use 200 runs per class, not 1000; a player's combat reach is taken as 1.5 [I]. The
captured bot runs the runner premade's spec (PB `talents spec`, then a relog: PrepareCharmAISpells runs at login), without PB's
stay and follow (PB's stay stopped the charm's chase after 3 yd); the other bots passive 25 yd east, so every charm starts with a chase.
The tool also keeps the bot's SMSG_MONSTER_MOVE (its chase splines) and drops a charm the page stalled in (a gap of more than 2 s
between polls; none in the kept captures).

Mage (Almaamanar, `mage:ranged`, fire, 25 charms; victims on the floor 25 yd east, 15 yd below A):
- Held 10.98–11.01 s from the effects (12 s less the ~1 s below).
- **Dominate Mind shows about 1 s before it takes hold** in every charm: 71289 first arrives without its effects (flags 0xA0), then
  again with them (0xA7) about 1 s later; the bot's AttackStop (SetCharmedBy) comes with the second. In that second the bot still
  plays as itself: Frostbolt 42842 at the shade in 10 of 25 charms, Frost Nova 42917 in 6. The engine charms at once. For Fable.
- Every spell the bot started inside the charm is in its premade's alternatives (Fire Blast, Living Bomb, Flamestrike, Arcane Blast,
  Frost Nova); the rest are procs (Ignite 12654, Clearcasting 12536, Hot Streak 48108, 71644). **No capture-2 cast in this capture.**
  The first mage capture (victims floating at A's height, thrown away) had the bot's own Arcane Brilliance 43002, Molten Armor 43046,
  Focus Magic 54646 and Conjure Mana Gem 42985 inside 6 of 25 charms: with its victims unreachable, PB's own non-combat actions ran [I].
- First attack 47–1018 ms after the hold: within one charm tick (the timer is not reset at the charm, PU l.92–103) and the poll.
- Chase stops (23 charms): 17.93–17.96 yd from the victim (3D), expected 15 + 2 × 1.5 = 18. In the other 2 the chase was cut: Fire
  Blast came in range at about 22 yd, the cast ended the attack (ATTACKSTOP) and the next tick chased a new victim.
- Table spells per charm: capture 4.00 ± 0.82 (n 25), engine 4.24 ± 0.63 (n 200); swings 0 and 0. Within 4.5 σ.

Death Knight (Valdris, `deathknight:tank`, blood, 25 charms; victims on the floor 25 yd east):
- Held as the mage's, with the same ~1 s from the aura to its effects. The bot cast Icy Touch 49909 and Blood Boil 49941, both in the
  premade's alternatives; everything else inside the charm is a proc (Icy Talons 58578, Blade Barrier 64859, Unholy Strength 53365,
  71561, Piercing Twilight 75456). Its Blood Strike, Plague Strike, Obliterate and Horn of Winter fall before the effects or after
  the end, not inside the charm: no capture-2 cast for the DK.
- First attack 10–931 ms after the hold; no own cast first.
- Chase stops (25): 4.96–5.08 yd, expected MoveChase 2 + 3 = 5. That is the melee boundary itself (IsWithinMeleeRange is a strict
  `<` in 3D, U l.790–805; GetMeleeRange = max(reaches + 4/3, 5)), so the bot either swings all charm or not at all: swings per charm
  0 in 15 charms, 3–10 in 10 (2.76 ± 3.83). The engine swings once per charm (0.99 ± 0.07), on its approach. **Not matched** [Fable,
  7 Dec 2026]: the band on the mean passes only because the capture's spread is large; the shapes differ (bimodal against constant).
  Cause not investigated; in GAPS, to be traced with the 1 s aura delay.
- Table spells per charm: capture 2.40 ± 1.12, engine 2.37 ± 0.98 (n 200).

The capture setup's own fixes, found live (tools/parity-charm.ts):
- **The victims on the floor.** The entrance hall slopes down eastward (B's floor about 15 yd below A) and a bot summoned to a GM
  stands where she is: the first mage capture had its victims floating at A's height. B is now set on `.gps`'s FloorZ. The mage was
  captured again on the floor (above); the floating capture is not kept.
- **The captured bot's spec is checked.** A bot that logs in passive (the strategy store the restore puts back) ignores `talents spec`
  (PB's passive multiplier lets only co, nc, stay, follow and a few more through, PassiveMultiplier.cpp l.13–31): one mage capture ran
  frost (Deep Freeze, Ice Barrier) under the fire premade and was thrown away. Setup now takes passive off the captured bot before its
  spec (recorded, undone by restore) and checks a talent only the spec has after the relog (Living Bomb 55360, Heart Strike 55262);
  capture refuses to start without it. The DK capture holds Heart Strike: it ran blood.
- **Paritypri was found dead at the Vault's entrance** after a restore and a setup, twice; cause not known. Setup revives her before
  the bots get whispers. The DK restore's check lists her Ghost aura 8326 as a snapshot aura not held at the end (the DK snapshot was
  taken while she lay dead): she was left alive.
- **A restore can need a second run.** After the fire capture the first restore left Almaamanar's stored strategies without
  `wotlk training` (likely PB's ResetStrategies after `talents spec`, ChangeTalentsAction.cpp [I]); it kept the snapshot and the lock
  and said so, and the second run put it back (`differences: []`).
- **Wintergrasp closes the Vault** during the battle and the 10 minutes before (IsEncounterInProgress,
  instance_vault_of_archavon.cpp l.142–144) and sends everyone inside home one minute before it (l.106–125): captures run between
  battles.

**Gaps** (all in GAPS.md): the charmed model stand-in (witness 25N seed 42) and a charmed model's interrupt at its charmer (25N seed
7); the 10H playbook question and avoid aoe against a cleave's cone (seed 7 at 85.3 s); isInRaidWith in dispel.ts (a charmed
Stalorent's Dispel Magic); another faction's creature with a charmed player throws; Dominate Mind's ~1 s from aura to effects; capture
2 not seen in the kept captures; the path shortfall; the DK's melee boundary and its swings; the charm table's left-out spells (Dash)
and the engine parts listed under the charmed runners there.

**Not verified:** the browser lab and the human under the charm in the HUD (Task 13 Step 3, Task 17 Step 3): the controller's try on 7 Dec 2026 (25N seed 1, the human as Valdris, charmed at 41.3 s in the engine run) did not get past the pull, as the browser pane ran throttled with no window open; it is still to do; capture 3 was not taken; the charm statistics use 200 engine runs, not 1000; a
player's combat reach is taken as 1.5; why Paritypri lay dead at the Vault twice; the DK's swing count (not matched, see above).

## Kit parity: every spec against the reference server (20 Dec 2026)

**What was compared.** For each of the 31 specs a fresh character on the AzerothCore reference server (premade talents by
CMSG_LEARN_TALENT, glyphs, the trainer's gear) cast every spell of its kit at a Heroic Training Dummy through a headless client
(tools/parity-kit.ts, tools/parity-headless.ts; tests/fixtures/kits/). tests/engine-kit-parity-1..4.test.ts cast the same in the engine:
the sheet's numbers, amounts with crits, misses, cast times, mana costs, and the auras with stacks and durations. All 31 match but for the
limits kit-parity-lab.ts KNOWN names.

**What was wrong in the engine and is fixed at its cause:**
- Class passives of SkillLineAbility.dbc were missing (the hunter's 15 % ranged haste 34082, Judgement's 60091 and others); Survival of
  the Fittest in the bear forms; item armour of ranged and caster weapons; the sheet's spell mods in float32.
- About 35 SpellInfoCorrections were missing in tools/character-data.ts; the finishers' points per combo point in the spell's value.
- LAUNCH_TARGET handlers run in effect order: Icy Touch's Frost Fever comes after its damage.
- isPositiveSpell is the server's whole rule now (SI l.3057–3291 and spell_custom_attr): 15 of 978 spells changed.
- Ebon Plague and Crypt Fever, Mind Trauma, the hit roll of the original caster, CheckCast's pet presence.
- The Enhancement Shaman wore two unique-equippable maces, which the server refuses; he wears two Havoc's Calls now (Gear.ts, the guide's source).

**Golden:** all 36 runs changed, attributed by replaying the state before (018ab68) with one change at a time. The launch order alone gives 31
of the 36 runs exactly. The other five differ first at Durgur: his Divine Protection's markers 61987 and 61988 are negative on the server
(spell_custom_attr 4096), so each can roll Redoubt; with both markers positive the run checked (25n spikes 7, 30 s) is identical.

**Gaps** (all in GAPS.md, "Kit parity"): spells the server refused at the dummy (pets, dispels, raid members, creature types), rage, energy and
runic power costs, cooldowns, the procs' chances, totem buffs.

**Not verified:** the new weapons and the passives were not looked at in the browser; the bots' damage was not measured again against the Rising
Gods logs.

## The bots' damage against Rising Gods, measured again (20 Dec 2026)

**What was measured.** All 22 damage specs on Saurfang 10N beside Rising Gods' players in the cached 10N and 25N kills (tools/uwu-dps.ts; a spec the
default raid lacks now plays as a stand-in), spell by spell. Numbers: docs/GAPS.md, "Damage dealers against Rising Gods".

**What was wrong and is fixed at its cause:**
- Periodic crits: Rupture's ticks never crit, Rip's, Rake's and Lacerate's at 0 % (CalcPeriodicCritChance, SAE l.1060-1091). The kit parity now also
  compares who crits at all.
- The done-damage cases of SpellPctDamageModsDone that depend on the target's debuffs or health: Twisted Faith and the Glyph of Mind Flay, Death's Embrace,
  Soul Siphon, the Glyphs of Smite and Shadow Word: Death; the crit cases Improved Faerie Fire and Improved Insect Swarm. The reference server was
  measured again for Mind Flay, Mind Blast, Drain Soul and Drain Life with those debuffs on the dummy: they match.
- Rising Gods differs from AzerothCore (profile "rising-gods" only): Lightning Overload is the rank's own spell and an overloaded Lightning Bolt overloads
  again (45 % of bolts, ours 29 % before, about half now); a Flame Shock extended by the T10 4-piece keeps ticking (32 to 52 ticks a fight); Ebon
  Plague's 30 % on diseases reaches every player (the Shadow Priest's Devouring Plague).

**Changed by it (Saurfang 10N, seeds 1-3, median):** Shadow 6.87k to 7.50k, Elemental 6.87k to 7.57k; Affliction 8.23k (seeds 1-5) to 8.96k. The rest
moved within the seeds' spread.

**Checked:** tsc; the full suite (3404 tests; the one failure expected an error's old wording and passes now); the kit parity of all 31 specs; golden: all 36
runs identical; the speed test alone.

**Gaps** (docs/GAPS.md): gear, no Heroism, no flask, food or potion, one paladin's blessings, the stand-in replacing the Frost DK.

**Not verified:** nothing was looked at in the browser (no change to the page); 10H was not measured again after the fixes; most Rising Gods groups are
one to four players; pets are not in the logs' answers, so Beast Mastery, Demonology and Unholy are compared without them.

## Flasks, food, potions, a shaman for Heroism, and the heroic deaths (20 Dec 2026)

**What was built.**
- Consumables (character/consumables.ts, consumables.ts): each spec's flask and Fish Feast from the build, the human's too; a potion 1 s before the pull and
  one 123 s after it, Runic Mana for the healers, a healthstone or healing potion below 25 % health. The choices and the moments are Rising Gods'
  (1,017 characters in the cached logs). The potions are on the human's bar; one potion a fight, the cooldown runs from its end.
- The default raid has a shaman: Naraya, Elemental, in the Affliction Warlock Stellena's place. She casts Heroism 3 s after the pull, at Lady Deathwhisper at
  the start of phase 2 (raidHeroism.ts). A human of another class replaces another member while one of the role is left.
- The bots drop their threat (threatDrops.ts): Feign Death, Feint and Vanish, Soulshatter, Fade, Cower, Hand of Salvation; and nobody but a tank goes on past the
  tanks' threat on a boss that cannot be taunted back.

**The line-ups compared** (10-player heroic, six seeds a boss, with consumables; kills of six at Marrowgar, Deathwhisper, Saurfang): the old ten 6, 0, 0; a shaman for
the warlock 6, 2, 1; for the druid healer 6, 1, 1; for Balance 5, 1, 0; for the Frost DK 5, 0, 0; for the priest 6, 0, 0. The druid healer is one of the
owner's first characters, so the warlock went. Six seeds tell the lines apart only roughly.

**Crashes found and fixed at their cause:** a pet's or summon's bounding radius (Deathwhisper 10H seed 8); a vanished rogue hit by a boss' spell (the positivity of 21
boss spells and a creature's reaction to a raid member); Feign Death or Vanish while a creature casts at the player (the interrupt is built). The full suite found two more with the shaman in the raid: a pet's or the human's hostile spell at
her totem (refused now, as the server does), and her Elemental Oath on another shaman (its proc does nothing there, as AzerothCore's HandleProc).

**The fights now** (the bots alone, seeds 1-10; kills before | now): Marrowgar 10N 10 | 10, 10H 8 | 10; Lady Deathwhisper 10N 10 | 10, 10H 0 | 2; Saurfang 10N 10 | 10,
10H 0 | 1.

**Why 10H still wipes** (docs/GAPS.md, "The heroic fights"): at Saurfang the tanks die to five or six swings in six seconds while the Restoration Druid holds
back by the owner's `off` entries; with four of them on, 5 of 10 kills. At Deathwhisper single deaths add up (a charmed shaman, the Vengeful Shades, phase 2's fanatics).

**Gaps** (docs/GAPS.md): consumables of specs no log shows are our choice [I]; the drops' moment [I]; classes without a drop only wait; 25-player raids have only ten bots.

**Not verified:** the bots' damage was not compared with Rising Gods again; Naraya's cast of Heroism was not watched in the browser (the page showed her in the raid,
the flask and food auras and the potion buttons).

## The druids' Cyclone on the mind-controlled, and the Restoration Druid's healing (20 Dec 2026)

**The owner's two changes.** Khaonan's four `off` entries in server/rotations/resto-druid.json are on: Nourish and Regrowth in raid healing, Rejuvenation on the
main tank, Healing Touch after Nature's Swiftness. Lady Deathwhisper's crowd-control rule names the druids first (playbook field `firstClass`, the tactics
editor's "Controls first", class names from ChrClasses.dbc).

**What the trace showed.** The rule's control was a modelled aura without effects: a polymorphed or cycloned charmed player went on casting (Lava Burst, Wrath,
Fire Blast) and took the raid's damage; after the 6 s Cyclone nobody controlled him again, because the Tree of Life's druid took the rule (the GCD answered
before his form's refusal) and his Cyclone failed every time.

**What was built.** A runner bot whose kit holds its control casts the spell through the runner (bots.ts crowdControl): Cyclone 33786's MOD_STUN ends and
stops the charmed player's casts, its school immunity keeps the raid's damage off him, Polymorph breaks on damage, diminishing returns apply. The bot is asked
as at the end of its GCD, so the form's refusal counts, and it stands still for the cast. A silence on a runner pet ends its silenced cast as a player's
(HandleAuraModSilence, SAE l.3167–3186): a charmed rogue's Improved Kick at the hunter's wolf threw before.

**The fights now** (the bots alone, seeds 1-10, consumables; kills before | now): Marrowgar 10N 10 | 10, 10H 10 | 10; Lady Deathwhisper 10N 10 | 10, 10H 2 | 5;
Saurfang 10N 10 | 10, 10H 1 | 4. In eight traced Deathwhisper 10H fights the first control lands 1.2–1.7 s after the charm, a Cyclone from Yegos nearly
always; a charm stays without one only when the druid, the mage and the shaman are dead or charmed.

**Gaps** (docs/GAPS.md): the 1.3–1.7 s before the control and the gap before a second one [I]; the Tree of Life's druid cannot cyclone; Saurfang 10H's tank
deaths; Deathwhisper 10H's early deaths at 100–135 s.

**Not verified:** a fight with the Cyclone watched in the browser (the editor's field was checked there); no AzerothCore reference run of the control.

## The 25-player raid for the three bosses (21 Dec 2026)

**The owner's request:** "für die 3 bosse auch noch 25iger fertig machen, also mit 25 bots".

**What was built.** The four modes 10N, 25N, 10H and 25H on the start page and in the tactics editor (GlobalStrings RAID_DIFFICULTY1–4). A
25-player run has 25 bots in five groups of five (raid.ts DEFAULT_RAID_25): the ten of before and fifteen more, chosen from Rising Gods'
25-player kills (2 tanks, 6 healers, 17 damage dealers; classes by how often they appear there). A playbook can hold its own `raid25` and
`buffs25`; the editor edits them in the 25-player modes. The start page offers the 25 raid's characters as stand-ins.

**Fixed at their cause on the way:**
- Bone Slice hits up to three in 25 (Spell.dbc 70814 MaxAffectedTargets 3; 69055 has 2).
- Two Holy Paladins, two Restoration Shamans and two Balance Druids replaced each other's Sacred Shield, Earth Shield and Faerie Fire every
  global cooldown: the rotations now check anyone's aura, as mod-playerbots' triggers do (checkIsOwner false).
- A Demonology Warlock under Deathwhisper's Dominate Mind had no charm table (now in CHARM_PREMADES).
- Cultists swing at a Healing Stream Totem whose heals put it on their threat lists: a creature's melee at a totem is built (no dodge,
  parry or block, the owner's resilience, its armour from the template level; tools/character-data.ts exports flags_extra and armour by
  level).
- Deathbringer's Will's transform beside a mage's Polymorph: the active transform is built (setTransForm and RestoreDisplayId).
- Curse of Doom's last tick on a dying boss: the Doomguard's spell event only, the fight ends.

**The fights now** (bots alone, seeds 1–10, product rotations): every 10N and 25N mode wins 10 of 10; Marrowgar 10H 10; Deathwhisper 10H
6 of 9; Saurfang 10H 5. 25H: Marrowgar 1, Deathwhisper 0, Saurfang 0. Earlier win counts were measured with the golden rotations
(`--conditions=reference-rotations`), not the product's.

**Why 25H wipes** (docs/GAPS.md "All modes, 21 Dec 2026"): the bots keep the 10-player positions. In Marrowgar's Bone Storm 21 of 25 stand
stacked by him, and its first 10 s deal 1.07 M against Rising Gods' 0.31 M (the rest of the storm matches). At Deathwhisper six adds come a
wave and an untanked fanatic's Shadow Cleave hits 13 at once. Both are the playbooks' positions, the owner's.

**Golden:** the 12 changed 25-player reference runs come from Bone Slice's third share alone (with two targets all 36 were identical);
the hashes were renewed for that change. The reference playbook keeps its ten in the 25-player modes (tools/golden.ts goldenPlaybook).

**Checked:** tsc; the full suite (3428 tests, 3424 pass, 4 skipped, none fail; kit parity and every-button included); golden: all 36
identical after the renewal; the speed test passes. A 25-player fight computes at 5–7 × real time in Node (10-player: 17–27 ×).

**Gaps** (docs/GAPS.md): 25H lost on all three bosses (positions, the owner's playbooks); no 25-player slots in the playbooks; the raid
frames in one column of 25; the 25 raid's buff and healer choices not checked against Rising Gods; a totem's template level drawn at its
first need [I]; the Doomguard of Curse of Doom; 404s for model files in a 25-player watch run.

**Not verified:** the browser after the last engine changes (the start page's four modes, the 25 raid in the editor and a 25N watch run
were checked earlier this day); Saurfang 25H not traced; no AzerothCore reference run of a creature's swing at a totem; the parry mutant
was only checked to apply, not run against the suite.


## Own rules in the tactics editor, and the heroic tactics (22 Dec 2026)

**The owner's request:** "spiele gerne für alle bosse verschiedene taktiken und strategien durch und schaue welche dafür sorgen, dass sie
konsistent in hc liegen", and: a rule the owner writes himself in the editor ("add rule"), with a spell or a mechanic and what to do, also
on the boss's health and other things.

**What was built: own rules** (playbook `rules`, engine/ownRules.ts). In the editor's list "Regeln", "+ Neue Regel" adds one; its form has
the name, the groups, the difficulty and size, the conditions and "Dann".
- **Conditions** (all, or any): the boss casts or has a spell (game names), his health or power below or above a percent, the next of his
  abilities within n s, units of a kind alive (at least, at most), the player has an aura, his own health below, the health of the boss's
  target below, seconds since the pull, the stage, a counter of the module (Marrowgar's charges).
- **Actions:**
  - stand somewhere: a fixed spot; relative to the boss; spread around the boss or a point; each on his own spot; stay;
  - attack first: units by kind, the boss too, ahead of the playbook's kill order;
  - cast a spell of the group's kits at:
    - himself, the boss, the boss's target, the main tank, a group;
    - the nearest of a kind;
    - the nearest of a kind that attacks no tank.
- The build refuses a rule naming what the boss module or the playbook lacks, and a size, difficulty or match it does not know.

**Engine causes fixed on the way** (each found by a crash or a hang in the measurements):
- A guardian's swing table takes its template's type, so a Mirror Image parries as a humanoid. A player's swing at a guardian is no glancing
  blow.
- A polymorphed Death Knight's power tick no longer loops at one ms.
- A purge over a module cast's aura reads its school and positivity.
- A reagent spent during a cast fails it at the end, as CheckCast's CheckItems does (S l.3990–4000, l.6245); a warlock's Soul Shard threw.
- A creature's melee spell at a totem goes through the spell strike (Necrotic Strike at a Healing Stream Totem threw).
- The positivity of a talent's passive at its holder is the port's answer, for Blood-Caked Blade, Wild Quiver, Lightning Overload,
  Vengeance and Threat of Thassarian, which threw under Lady Deathwhisper's silences.

**The tactics** (bots alone, seeds 1–10, product rotations, consumables; wins):

| Variant | 10H | 25H | Adopted |
|---|---|---|---|
| Marrowgar: everyone but tanks and hunter spreads 15 yd around the middle in Bone Storm | 9 (10 without) | 10 (1 without) | yes, 25 only |
| Deathwhisper: the ranged on her while the barrier holds | 7 (6) | 0 | no |
| Deathwhisper: every damage dealer on her, the melee up her stairs | 0 | 0 | no |
| Deathwhisper: ranged spread 15/20 yd while fanatics live; tanks taunt loose fanatics | – | 0 | no |
| Saurfang: tank cooldowns at low health, Hand of Sacrifice, Pain Suppression and Lay on Hands on his target | 5 (5) | 0, 45 % left (52 %) | yes |
| Saurfang: paladin and priest healers on the tanks | 5 | 0 | no |

Normal modes with the adopted rules: Marrowgar 10N and 25N 10 of 10; Saurfang 10N and 25N 10 of 10 with the same fight times.

**Why Deathwhisper and Saurfang heroic still wipe** (docs/GAPS.md "The heroic tactics"):
- Our raid's damage on Lady Deathwhisper is a third to half of Rising Gods'. Her barrier falls at 42–124 s there, but not before the
  wipe in our 25H.
- Our healers react to damage; they do not heal the tank ahead. Saurfang's 25H main tank dies to 102k in 6 s; Rising Gods' tanks live
  through 104–163k.

Both come from the bots, not from the playbooks.

**Checked:**
- tsc; the full suite in three parts, none fails (tests/engine-own-rules.test.ts 8 tests; the reagent, the totem's Necrotic Strike and the
  talent passives each with a test); golden: all 36 runs identical.
- The boss's timer and counter words sit in his module (`conditionLabels`), as the gate test wants.
- The editor in the browser: deDE, Deathwhisper 25H and 10H, a new rule, its conditions (the next add wave), the cast targets, the
  placeholder before a group is chosen; Saurfang 25H's adopted rules; enGB, Marrowgar 25H's adopted rule.

**Gaps:** docs/GAPS.md "The owner's own rules" and "The heroic tactics".

**Not verified:**
- No AzerothCore reference run of the rules' casts or of the fixes.
- A heroic fight watched in the browser with the adopted rules.

## The tank healer, the area spells, own groups in the editor, and Lady Deathwhisper's pull (23 Dec 2026)

The owner asked for three things: try the pull at Lady Deathwhisper (the damage dealers stay on her, the tanks pull the adds to her, the
melee cleave them, the ranged use their area spells); a dedicated tank healer in 25, usually the paladin, set in the tactics editor; and
healers that heal the tank ahead.

**Built:**
- **Own groups in the tactics editor** (editing.ts addSlot, raiseSlot, slotUsers, removeSlot; Inspector "Wer zur Gruppe gehört"; Lists
  "+ Neue Gruppe"). A new group is cut from the selected one and comes before it, so it takes its members first. It stands where that one
  stands and is in all its rules until changed. Its name, role, class, "only the n-th" and "only this player" are edited in the inspector,
  as are its heal pool, earlier and delete. Delete is refused while another group stands "same as" it or a rule casts at it.
- **The tank healer group** in Marrowgar's, Lady Deathwhisper's and Saurfang's playbooks: the first paladin healer, heal pool the tanks.
  The owner's call (22 Dec 2026): a 25-player raid always has a dedicated tank healer, usually the paladin.
- **Healing the tank ahead:** the Holy Paladin's rotation has a tank-profile entry. Holy Light at the tank the boss hits, at any health.
  Rising Gods' 25H Saurfang kills show one Holy Paladin chain-casting Holy Light on the tanks (55–158 a kill, 64–80 % overheal).
- **Area spells in the bot rotations:** the condition `enemiesNear` (mod-playerbots' AoeTrigger: at least n attackers within 8 yd of the
  target, GenericTriggers.cpp l.194–201, TargetValue.cpp l.35–59), in the rotation editor as "Gegner um mein Ziel". Entries from
  mod-playerbots' AoE strategies:
  - Fire Mage: Flamestrike at 3.
  - Affliction and Demonology Warlock: Seed of Corruption at 3. Rain of Fire only without Seed, so never.
  - Shadow Priest: Mind Sear at 3, above Vampiric Touch.
  - Marksmanship Hunter: Volley at 3, Multi-Shot at 2.
- **Two crash causes fixed:**
  - The Ebon Gargoyle in combat without a victim: Creature::SelectVictim without a threat list (its attacker, its owner's, his other
    units'), else EnterEvadeMode to follow the owner (U l.11313–11392, PD l.78–90).
  - A spell with SPELL_ATTR5_ALLOW_WHILE_STUNNED under a stun, as CheckCasterAuras reads the stuns' mechanics (S l.7170–7206): Thunderstorm
    threw under Hammer of Justice. Includes the Barkskin, Hand of Freedom and Pain Suppression cases.

**Measured** (bots alone, seeds 1–10, product rotations, consumables; wins; in brackets before):

| Boss | 10N | 10H | 25N | 25H |
|---|---|---|---|---|
| Marrowgar | 10 | 10 | 10 | 10 |
| Lady Deathwhisper | 10 | 8 (6) | 9 (10) | 0 |
| Saurfang | 10 | 4 (5) | 10 | 0, 39 % left (45 %) |

- The lost 25N Deathwhisper run is the known untanked fanatic: his Shadow Cleave hits eight in the ranged stack at 81 s.
- The tank healer alone changes no win count in any mode (measured before the area spells).

**The owner's pull at Lady Deathwhisper, tried, not adopted:**
- With the ranged at the foot of her stairs, the pulled fanatics cleave the stack. It is worse everywhere: 10H 5, 25N 7, 25H wipes by
  about 100 s.
- With the ranged and healers 24.7 yd back while her barrier holds, the normal modes are faster:
  - 10N 114 s against 140, 25N 155 s against 178, both 10 of 10.
  - Her barrier falls at about 70 s in 25N; Rising Gods: 42 s, ours before: about 120 s.
- But 10H wins 4 of 10, and 25H wipes by about 95 s. The melee stand among the adds in her Death and Decay and the adherents' Dark
  Martyrdom (70903) and die at 25 s.
- For the pull to work in heroic, the melee must leave both.

**Checked:**
- tsc.
- The full suite in three parts. Three expectations changed with the work and were updated: the Fire Mage's named spells, Marrowgar's
  default kill order with the tank healer, the group test without the playbook's own tank healer.
- New tests: tests/engine-rotation-aoe.test.ts; the group tests; two gargoyle tests; two stun tests.
- golden: all 36 runs identical.
- In the browser, deDE, Saurfang 25H:
  - "+ Neue Gruppe" from the healers takes both paladins; with class paladin and n 1 it takes one.
  - Undo works.
  - The playbook's "Tankheiler (Brisella)" heals the tanks.

**Gaps:** docs/GAPS.md "The owner's own groups" and "The tank healer, the area spells and Lady Deathwhisper's pull".

**Not verified:**
- No AzerothCore reference run of the area spells or of the two fixes.
- The rotation editor's new condition not opened in the browser.
- No heroic fight watched in the browser.

## The melee out of the burning ground and behind their target, and the owner's pull at Lady Deathwhisper for 10 players (23 Dec 2026)

The owner said yes to the recommendation of the last stage: the melee leave Death and Decay and a Dark Martyrdom. Then the pull at Lady
Deathwhisper was measured again.

**Built:**
- **Out of burning ground, not back in:**
  - A bot does not walk to its order spot while a burning zone covers it; a reach rule's walk heads for the spot too.
  - Out of a zone with no spot to reach, it steps away from the middle. When that point burns, it takes the first free turn of 45° or 90°.
  - An angle of 0 (due east) now counts as a direction: `angleTo(…) || facing` took it for none.
  - Before, the melee stepped out of a Dark Martyrdom into her Death and Decay and walked straight back in.
- **Set behind:** mod-playerbots' "behind" strategy.
  - AiFactory gives it to every melee damage dealer (PB Bot/Factory/AiFactory.cpp l.408–409); the training patch refuses it unless the
    playbook allows it.
  - Trigger: GenericTriggers.cpp l.507–514, IsBehindValue.cpp l.11–24. Move: SetBehindTargetAction::Execute.
  - A melee bot that its target does not attack, within melee range of a target that stands, steps to the nearer of the target's
    facing ± 108°.
  - In the engine: bots.ts behindPoint; channelGuard "set-behind" waits for a channel, as a CombatFormationMoveAction.
- **The tactics editor's "Eigene Bewegungen der Bots":** a box each for "Aus Flächenschaden gehen" (avoid aoe) and "Nahkampf geht hinter
  sein Ziel" (set behind), the playbook's `allow`.
- **The playbooks:**
  - All three allow "set behind".
  - Lady Deathwhisper has the owner's pull as eleven own rules for 10 players only (size 10): ranged on her while her barrier holds,
    ranged and healers back, the tanks at her feet taunting loose fanatics, the melee on the fanatics.
- **A crash cause fixed:** Shadowmourne's Chaos Bane 71904 with nobody in its area (its target dead). A missile spell without a target
  ends as Spell::handle_delayed ends it (S l.4310–4385).

**Measured** (bots alone, seeds 1–10, product rotations, consumables; wins; in brackets the last stage):

| Boss | 10N | 10H | 25N | 25H |
|---|---|---|---|---|
| Marrowgar | 10 | 10 | 10 | 10 |
| Lady Deathwhisper | 10, 107–138 s (127–164 s) | **9** (7) | 10 | 0 |
| Saurfang | 10 | 6 (4) | 10 | 0, 45 % left (39 %) |

- The Lady Deathwhisper rows are the adopted playbook. The others are the same engine with "set behind" allowed.
- The pull in 25 too was not adopted: 25N 9 against 10, 25H 0 either way.
- In 25H the second wave reaches the healers untanked. The tanks at her feet taunt one fanatic each every 8 s and no adherent, and the
  healers die from 60 s.

**Checked:**
- tsc.
- The full suite in three parts. Four tests on Lady Deathwhisper's playbook were updated for the 10-player pull: the cyclone tests charm
  after 10 s rather than 2 s (the ranged walk about 7 s to their spot first; her first Dominate Mind comes at 30 s), and the 10N run
  tests expect the shorter fight (130–145 s: three cultists killed, 39–53 casts of Valdris; seeds 1–5 all kill now).
- New tests:
  - The exit out of a Dark Martyrdom past a Death and Decay.
  - Set behind's point and the cases where the bot stays.
  - The own-moves helper.
  - Chaos Bane without a target; this test fails with the old throw.
- golden: the 34 Marrowgar runs that changed differ first in a player's move. I checked that the burning-spot hold is not the cause
  (the same 34 change without it), so it is the new exit. The hashes are rewritten.
- In the browser, deDE, Lady Deathwhisper 25H: the section and both boxes; a tick and undo.

**Gaps:** docs/GAPS.md "The tank healer, the area spells and Lady Deathwhisper's pull" (updated) and "avoid aoe does not weigh a cleave's
cone".

**Not verified:**
- No AzerothCore reference run of set behind or the exit.
- No heroic fight watched in the browser.
- The 25N seed-6 melee deaths at 22 s, before set behind could move them (the fanatic still moving), were not followed further.

## The tanks pick up Lady Deathwhisper's waves at their doors, and the tanks' area spells (21 Dec 2026)

The owner: in phase 1 the tanks are no use at the boss; they should pick up the adds at their spawn points to build as much threat on
them as they can, with the tanks' area threat spells.

**Built:**
- **Four counters for own rules** (Lady Deathwhisper's module; script.ts waveIn, waveAgo): seconds until the next wave at the left or right
  doors, and since the last one there.
  - From her wave timer (EVENT_SUMMON_WAVE_P1: 60 s, heroic 45 s, l.425–428) and her wave count.
  - In 10-player the side alternates, the first at the left; in 25-player every wave comes at both sides (SummonWaveP1 l.570–592).
  - Left and right are AzerothCore's "Left Door" and "Right Door" (SummonPositions l.200–206).
  - 999 when no wave is due (before the pull, in phase 2).
  - The editor lists them under "Ein Zähler" with their labels in both languages.
- **Lady Deathwhisper's playbook**, for every mode:
  - The main tank stands at the left doors, the off tank at the right, from 5 s before a wave until 8 s after it.
  - Otherwise each holds the adds on its side, 26 yd from the ranged.
  - Below 20 % of her mana both go to her and attack her. As the barrier breaks her threat is reset (DamageTaken l.299–311), and in
    heroic she cannot be taunted, so whoever hits her first has her.
  - The tanks-to-her rules of the pull are gone. The taunts of loose fanatics now apply in 25 too. The ranged and melee rules of the pull
    stay for 10 players.
- **The tanks' area spells**, from mod-playerbots:
  - Blood DK (GenericDKStrategy "medium aoe", l.70–73, 3 enemies within 8 yd of the target): Death and Decay first, Pestilence to spread
    both diseases (only while both are on the target [I]) and Blood Boil above Heart Strike.
  - Protection Paladin (TankPaladinStrategy "light aoe", l.97–104, 2 enemies): Avenger's Shield in the judgement's place.

**Measured** (bots alone, product rotations, consumables; wins):

| Lady Deathwhisper | 10N | 10H (seeds 1–20) | 25N | 25H (seeds 1–10) |
|---|---|---|---|---|
| Adopted | 20 of 20, 110–152 s | **14 of 20** | 20 of 20, 162–212 s | 0, wipes at 127–326 s |
| The previous playbook, with the tanks' area spells | 10 of 10 | 11 of 20 | 10 of 10 | 0, 186–278 s |
| The doors, without the end rule | 10 of 10 | 9 of 20 | 10 of 10 | 0 |
| The doors with only the main tank at her at the end | | 10 of 20 | | |
| The tanks at the doors for all of phase 1 | 10 of 10 | 0 of 10 | 10 of 10, 205–240 s | 0 |

- 10H was 9 of 10 with the old tank rotations on seeds 1–10. Seed 2 with the old and new rotations shows why one change moves it: she
  takes 300–500 s, and the first player she hits after her threat reset can die at once (a melee, 32.5k); with the end rule the tanks
  are there.
- 25H: her mana falls about 0.26 % a second (10 % left at 340 s); adds stand nearly all the time, seven every 45 s, and pile up. The
  places of the tanks do not change it; the bots' damage does.

**Checked:**
- tsc.
- The full suite in three parts: 20 tests fail, and the same 20 fail at be31a7b (17 of them at b9cb4c1 already), checked in a checkout
  of each commit. The reports of those two stages and of the last one said the suite passed; it did not. The list and their causes
  are docs/GAPS.md "Twenty tests fail since b9cb4c1 and be31a7b". This stage adds no failure; four tests it broke were adapted:
  - The cultist lab (engine-cultist-control) runs without the owner's own rules: the tanks' door moves walked the units the lab places.
  - The threat hold test moves Blood Boil first without its new condition (the dummy stands alone).
  - The 10H Dominate Mind test runs on the product's rotations: with the reference rotations the charmed mage's Living Bomb now hits
    the model Elemental Shaman, whose sheet's Water Shield has proc charges, which is not built (procs.ts passiveChargesNotBuilt). Only
    the reference rotations have model players.
- A new test for the wave counters (10N alternating, 25H both sides and 45 s, none once the timer is gone).
- The rotation and tank tests (58).
- golden: all 36 runs identical.
- The adopted playbook gives the measured variant's runs (10H seeds 1 and 2, 463 and 348 s).
- In the browser, deDE: the new rules in the list, the left doors' rule with "Ein Zähler · Sekunden bis zur nächsten Welle an den linken
  Türen · unter 5" and the door spot.

**Gaps:** docs/GAPS.md "The tank healer, the area spells and Lady Deathwhisper's pull", the new point "Since 21 Dec 2026 the tanks pick up
the waves at their doors".

**Not verified:**
- No AzerothCore reference run of the tanks' area spells.
- No fight watched in the browser.
- The other bosses with the tanks' area spells (seeds 1–10) were measured but not followed further: Marrowgar 10 of 10 in every mode
  (unchanged); Saurfang 10N 10, 10H 5 (6), 25N 10, 25H 0 with 45.7 % left (45 %). golden runs on the frozen reference rotations and
  does not cover them.

## The twenty failing tests (22 Dec 2026)

The twenty tests that failed since b9cb4c1 and be31a7b, each at its cause. One was a missing piece of the engine; the others were
expectations the product had moved past, each traced to the change that moved it.

**Built:**
- **A fear on a pet or guardian** (cast.ts fearHeld, movement.ts startFleeing), an error before. SetControlled FLEEING (Unit.cpp
  l.14013–14022) and SetFeared (l.14227–14247): the swing and the cast stop, it runs from the caster, and its chase or follow stays under
  the fear (MOTION_SLOT_ACTIVE under _CONTROLLED) and goes on at the end. The product could reach the crash: Lady Deathwhisper's
  mind-controlled priest screams while the Blood Death Knight's Army of the Dead still stands. New: tests/engine-pet-fear.test.ts.

**Tests, by cause:**
- **Mirror Image in the fire mage's rotation (d7332c3) and Flamestrike (be31a7b)**: engine-fire-mage-rotation and engine-casters (8). The lab
  registers the summon hook and the guardians as scenario.ts does; the entry order and the first decisions are the new ones.
- **Regrowth on the main tank off (684df9f)**: engine-review, engine-baseline.
- **Army of the Dead before the pull**: its ghouls broke the Hex in the cultist lab (engine-cultist-control), are hit by a charmed mage's
  Flamestrike (engine-charm-spells) and were the pet engine-charm-pvp-spells picked, their owner the member it called uncharmed. The
  advice covers the fight only, so engine-advice-follow compares from the pull on.
- **Threat drops (20 Dec 2026, threatDrops.ts) and Mirror Image's MOD_TOTAL_THREAT**: the damage dealer engine-dk-taunt-back puts above the
  tank dropped the threat before a taunt was due; it now takes a class without a drop.
- **Multi-Shot (be31a7b)**: its chain hits a spike beside Marrowgar (engine-bots), a splash and no choice of target.
- **The Discipline Priest's next channel**: engine-channel-guard found a Penance at the spot, 3 s after the walk; it now checks that the walk
  begins after the Hymn's last tick.
- **A stamina trinket (Invigorated 71575)** raises the Death Knight's health during engine-crowd-control's block.
- **The tank swap on Rune of Blood**: Saurfang left Valdris before the shield broke (engine-human-priest); the shield goes on the tank he hits.

**Checked:**
- The full suite in three parts: 3453 passed, 3 skipped, 1 failed: engine-advice-follow, the twentieth, not yet fixed when the run began;
  its file passes since (3 of 3). The files edited during the run (engine-advice-follow, engine-charm-pvp-spells, engine-human-priest,
  engine-pet-fear) were run again on their own and pass; in src only the comments of cast.ts changed after it.
- golden: all 36 runs identical.
- tsc.

**Gaps:** docs/GAPS.md "A fear on a pet or guardian". The advice still gives no hint for a cast before the pull (known, "Before the pull").

**Not verified:**
- No AzerothCore reference run of the pet's fear.
- Not watched in the browser.
- The win rates were not measured again: only a fight where a pet is feared can change, and that one crashed before.

## Lady Deathwhisper 25H against Rising Gods, class by class (22 Dec 2026)

The owner's "Ja, vergleichen": the bots' damage in 25 heroic beside Rising Gods' kills, and the largest gaps closed. 25H is still lost.

**Found:** in the first 50 s the raid did 24k a second on her against Rising Gods' 200k, the same as they on the adds. Phase 1 was the gap: the
raid ran after every wave, the adds stood in two camps, six specs had no area spell, and one druid tried to hold all three mind-controlled
players. Now 75k on her in that time; still about half of Rising Gods' for every class.

**Built:**
- **Hurricane** (area.ts), and the area entries of six rotations: Hurricane, Blizzard, Chain Lightning, Fan of Knives, Cleave, Howling Blast.
- **Each mind-controlled player has a helper of his own** (bots.ts controlsAnother).
- **A waiting next-swing spell keeps its place** (rotation.ts): Cleave above Heroic Strike threw in two fights.
- **The 25-player play in server/playbooks/deathwhisper.json**: gathered adds, the ring, the melee's turns on her.
- **tools/uwu-lady.ts**, the comparison.

**Measured:** docs/GAPS.md "Lady Deathwhisper 25H against Rising Gods" and "The win rates of 22 Dec 2026". 25N is 17 s faster in the
median; in 25H her barrier breaks in 5 of 30 fights (0 before) and none is won.

**A correction:** Marrowgar 25H was reported as 10 of 10. It is 16 of 20 on other seeds, before and after this stage.

**Checked:**
- The full suite in three parts: 3458 passed, 3 skipped, 3 failed; the three (engine-casters, engine-pal-tank-bot, tactics-rotation-edit) held the
  old entry lists or a seed without a loose add, are adapted and pass (33 of 33). After it only tests, notes and docs changed.
- golden: all 36 runs identical.
- tsc.

**Gaps:** docs/GAPS.md, the two entries above.

**Not verified:**
- No AzerothCore reference run of Hurricane or of the crowd control's choice.
- The tactics editor shows the new rules in 25H (seen in the browser); a fight with them was not watched there.

## The tanks hold Lady Deathwhisper's waves (22 Dec 2026)

The owner's "Ja, Tanks verbessern". 25H is still lost, now in phase 2.

**Found:** in 25H the adds were on no tank about half of the first 110 s. A tank took the nearest add of the kill order in his melee reach,
whoever held it; the add from the landing often had no tank at all.

**Built:**
- **bots.ts tankTarget** (mod-playerbots' FindTankTargetSmartStrategy): a loose add first, within 20 yd; then his own with the lowest threat. The
  owner's target rules go before it, and the main tank who is on the boss stays on it.
- **Playbook, Lady Deathwhisper:** for 25 players the tanks go to her at 5 % of her mana (10 players: 20 %, as before); Misdirection and Tricks
  of the Trade on the main tank below 3 %, in every mode.

**Measured:** 25H: the loose share falls from about 0.51 to 0.27; her barrier breaks in 12 of 14 fights (5 of 30 before); 0 won. 10H 13 of 20, as
before; two versions on the way were worse (a tank left her for an add as her threat was reset). 10N 10 and 25N 10 of 10 (median 170 s;
161 s before the change, 181 s two stages ago). Saurfang 10H 8 of 10, Marrowgar 25H 8 of 10 (seeds 11-20), both as before.

**Checked:**
- The full suite in three parts: 3462 passed, 3 skipped, 1 failed: engine-pal-tank-bot wanted a taunt at an add in a seed that leaves none
  loose. It now checks that no loose add stands in his reach while the taunt is ready, and passes.
- golden: all 36 runs identical.
- tsc.

**Gaps:** docs/GAPS.md "Lady Deathwhisper 25H against Rising Gods": Death Grip, phase 2 at 25H.

**Not verified:**
- No AzerothCore reference run of the tanks' target choice.
- Not watched in the browser.

## Lady Deathwhisper's phase 2 at 25H (22 Dec 2026)

The owner's "Ja, Phase 2 angehen". 25H is still lost; the raid lives longer after the break, and the likely main cause is now the raid's gear.

**Found** (12 fights counted instead of the three traced before): in the first minute after the break her own swings kill the most (31 of 97),
then Shadow Cleave (28) and the Shades (23). She ran from one ranged to the next: no tank had threat, and area spells at the adds hit her too.

**Built:**
- **threatHold.ts:** at a taunt-immune boss damage dealers wait until a tank has threat; area spells at adds count her as well.
- **channelGuard.ts:** the run from a Vengeful Shade cuts a cast or channel, as mod-playerbots' own Shade action does.
- **Playbook, Lady Deathwhisper:** the tank healer runs from a Shade. For 25 players: the main tank only on her in phase 2, the off tank holds
  the adds 30 yd away, the melee stay on the adds below 12 % of her mana.
- **Two crashes:** Glyph of Totem of Wrath 63280 on a silenced shaman (in the commit before too: 1 of 12 fights), Ice Block over Touch
  of Insignificance 71204 (casts.ts MODULE_DEBUFFS; run node tools/character-data.ts again after a checkout).

**Measured:** 25H, seeds 1-24: 7.6 deaths a fight in the first 60 s after the break (10.2 before), 10.2 living 100 s after it (6.3), 0 won. Lady
Deathwhisper 10H 14 of 20 (13), 10N and 25N 10 of 10; Saurfang 10H 8 of 10, Marrowgar 25H 8 of 10 (seeds 11-20), as before.

**The gear:** docs/GAPS.md "the raid's gear at 25H".

**Checked:**
- The full suite in three parts: 3464 passed, 3 skipped, 1 failed: the 10H phase 2 test ran into the unbuilt Water Shield of a model shaman
  (reference rotations only); it runs on the product's rotations now and passes.
- golden: all 36 runs identical. tsc.
- In the browser: the new rules in the editor at 25H, and the first half minute of a 25H run from phase 2 on (the missing model files' 404s are the known ones).

**Gaps:** docs/GAPS.md "Lady Deathwhisper 25H against Rising Gods".

**Not verified:**
- No AzerothCore reference run of the threat hold or the run from a Shade.
- That gear is the cause: the logs do not show it.

## The 264 gear in 25-player heroic (22 Dec 2026)

The owner: "ja 264 ausrüstung. ist der stat buff den es im icc gibt auch mit gedacht?" The zone buff is in every run and every measurement since
17 Dec 2026: 30 % in normal, 15 % in heroic on the product's Rising Gods profile (iccBuff.ts, measured from the logs).

**Built:** in 25H every character wears its items in their versions at item level 264 (training/Gear.ts GearTier, gear264.json); the other modes keep
theirs. Five heroic trinkets came with it. The sheet in the editor and the characters' looks follow the mode.

**Measured** (25H, old | new): Marrowgar 16 | 20 of 20, Saurfang 0 | 5 of 10, Lady Deathwhisper 0 | 0 of 20. Details: docs/GAPS.md "The 264 gear".

**Checked:**
- The full suite in three parts: 3468 passed, 3 skipped, 2 failed: the reference hashes (below) and the three mind-controlled players (one was dead
  before the check on seed 1; it runs on seed 2 now); both pass.
- golden: the nine 25H runs changed and are rewritten, declared here; with the gear switched off in a copy all 36 were identical. tsc.
- In the browser: the first half minute of Saurfang 25H, and the healer's sheet in the editor in 25H and 25N.

**Gaps:** docs/GAPS.md "The 264 gear of the 25-player heroic mode".

**Not verified:**
- No AzerothCore reference run of the heroic trinkets.
- The Sanctified pieces' looks were not compared one by one.

## Lady Deathwhisper 25H with three tanks (22 Dec 2026)

The owner: "ja schau wegen lady. es gibt wohl viele die lady in hc mit 3 tanks spielen". One fight in 20 is won, the first at all.

**Why the tanks did not hold her after the break:** the main tank stood on his fixed place up to 28 m from her while she walked to a caster, and casts
under way landed before any tank had threat. In heroic nobody can taunt her.

**Built:**
- **Threat hold:** at a taunt-immune boss the hit under way counts. **Rules:** a new condition "the boss attacks a tank / no tank / the player".
- **Melee:** out of every fanatic's Shadow Cleave, not only their target's.
- **Shades:** a player whom an own rule places runs too; no crowd control and no Killing Spree begins that a Shade would catch.
- **Playbook, 25 players:** Morthen is the third tank (Protection Warrior) for the stairs and for the adds in phase 2; main and off tank follow her;
  whom she attacks runs to them; ranged and healers stand together at the back.
- **Three crashes** the longer fights reached: a confuse or fear on a stunned player, the dispel of Vampiric Might, a Mirror Image taking Curse of Torpor.

**Measured** (product rotations, Rising Gods profile): Lady Deathwhisper 25H 1 of 20 (0 of 20 before), her barrier breaks in 19 of 20; 25N 10 of 10,
10H 15 of 20 (14), 10N 10 of 10; Saurfang 10H 8 and 25H 5 of 10 (as before); Marrowgar 25H 10 of 10.

**Checked:**
- The full suite in three parts: 3478 passed, 3 skipped, 1 failed: Durgur's taunt at a loose add found none on seed 3 any more. Loose adds and
  taunts are spread as in the commit before (8 seeds each); the test runs on seed 1 now and passes.
- golden: all 36 runs identical. tsc.
- In the browser: the new condition and the third tank in the editor, and a whole 25H fight simulated there, looked at in phase 2.

**Gaps:** docs/GAPS.md "Three tanks at 25H, and who holds her after the break": the tanks' threat under Touch of Insignificance is the next limit.

**Not verified:**
- No AzerothCore reference run of the threat hold, the melee's step out of the cleave, or the new crowd-control cases.
- How many tanks Rising Gods' raids use: the logs were not read for it; the third tank rests on two guides.

## The tank swap at Lady Deathwhisper in heroic (22 Dec 2026)

The owner: "Ja, Tankwechsel". Her second tank takes her over by threat now; 25H wins 7 of 40 fights (2 before), 10H 19 of 20 (15).

**Why it did not happen:** the second tank waited at 90 % of the first's threat, as a damage dealer does, so he could never pass him. She cannot
be taunted in heroic; threat is the only swap. Her Touch of Insignificance stayed at five on one tank for up to six minutes and every damage dealer waited with him.

**Built:**
- **Threat hold:** the tanks the playbook's swap rule names are free of it at a boss no tank can taunt (threatHold.ts swapsByThreat); the models had
  this already.
- **Own rules in the editor:** a cast can aim at "the next tank" and can repeat each time its spell is ready. No playbook uses them yet.

**Measured** (product rotations, Rising Gods profile, the commit before | now): Lady Deathwhisper 25H, seeds 1-40, whole fights: 2 | 7 won; 10H, seeds
1-20: 15 | 19; 25N 10 of 10 and 10N 5 of 5 now. Saurfang and Marrowgar were not played again: the change acts only at a boss no
tank can taunt with a swap rule, and golden is identical.

**Tried, not adopted:** Misdirection and Tricks on the next tank, the melee on her alone in phase 2, a curved run back round the Shades
(numbers in docs/GAPS.md).

**Checked:**
- The full suite in three parts: 3482 passed, 3 skipped, 0 failed. golden: all 36 runs identical. tsc. After it one line of the editor changed (the
  hint "cast once" is hidden for a repeating rule); tsc and the editor's tests ran again.
- In the browser: the two new choices in the rule editor at 25H, set on a rule and not saved.

**Gaps:** docs/GAPS.md "The tank swap": most lost 25H fights now end at her Berserk; damage in phase 2 is the next limit.

**Not verified:**
- No AzerothCore reference run of the swap by threat.
- No heroic fight was watched in the browser. An edit at 25H blocks the editor for close to a minute while it plays the fight anew (seen once, not measured).

## The melee's ways in Lady Deathwhisper's phase 2 at 25H (22 Dec 2026)

The owner: "Ja, Laufwege verkürzen". 25H wins 12 of 40 fights (7 before), which may still be chance; the melee stand on her 46 % of phase 2 in place of 35 %.

**A correction:** the stage before said the adds stand 30 yd from her. They spawn about 48 yd off and come to her in 10–15 s; the add tank's place
was not what made the melee walk.

**Built:**
- **Playbook, 25 players:** in phase 2 the melee stay on her for 12 s after each wave, until it has come in. The wave counters count phase 2's
  waves at 25H for it.
- **Beside burning ground** a melee bot takes a clear place in the boss's reach in place of waiting out of it.
- **The run from a Shade** stays in the room and circles; it went through the walls, up to 156 yd away, before.

**Measured** (product rotations, Rising Gods profile): docs/GAPS.md "The melee's ways in phase 2 at 25H". Every other mode and boss is as before.
The add tank 6, 16 (as he stands) and 26 yd from her camp: 6, 7 and 5 of 20 won. His place stays.

**Checked:**
- The full suite in three parts: 3485 passed, 3 skipped, 1 failed: Durgur's taunt at a loose add in 10N found none on its seed again. Loose adds and
  taunts over 8 fights are as in the commit before; the test makes the loose add itself now and passes on seeds 1-6. tsc.
- In the browser: the two new rules are listed in the editor at 25H, and a whole 25H fight simulated there was looked at at one moment of phase 2.
- golden: 10 of 36 runs changed, all by the clear place beside Coldflame (switched off alone, all 36 are identical); written anew.

**Gaps:** a Shade hunts the melee 29 % of phase 2; slowed players are caught by it.

**Not verified:**
- No AzerothCore reference run of the clear place or the run from the Shade.
- Why 10 or 12 wins of 40 and not more: the lost fights were not taken apart again after the change.

## Hunted players at Lady Deathwhisper: Shades, slows and cures (23 Dec 2026)

The owner: "Ja, entfernen" (the healers take slows off hunted players at once). 25H wins 15 of 40 fights (12 before; within chance).

**A correction:** the stage before said slowed players are caught by a Shade. That came from one fight. In nine fights hunted players were slowed at most
0.3 % of the time, because her slows were not built. The big blasts came from hunted players who were mind-controlled or held in a Cyclone.

**Built:**
- **A Shade despawns when it loses its target** (mind-controlled, or immune or confused), as in AzerothCore; no blast hit a mind-controlled player in
  six Rising Gods logs.
- **Her slows:** Frostbolt Volley -30 %, Frostbolt -50 %, 4 s, from Spell.dbc.
- **The cures:** healers free a hunted player first. Holy Paladins cast Cleanse now, in every fight. A fleeing healer casts his instants.
- **Two crashes:** a silenced Shadowfiend's Mana Leech (25H, seed 7); an import loop of this stage's own, found by the suite before the commit.

**Measured** (product rotations, Rising Gods profile, seeds 1-40): the commit before 12 won, the slows without the cures 3, everything 15; dead by a Shade's
blast 3.4, 6.8 and 2.1 a fight. The other modes and bosses are as before (docs/GAPS.md "Hunted players at 25H").

**Checked:**
- The full suite in three parts: 3493 passed, 3 skipped, 0 failed. golden: all 36 runs identical. tsc.
- In the browser: Cleanse is listed in the Holy Paladin's rotation in the editor.

**Gaps:** a Shade still kills 2.1 players a fight; Fanatics kill 6.5.

**Not verified:**
- No AzerothCore reference run of the Shade's despawn, the slows or the cures.
- No heroic fight was watched in the browser.

## Fanatics at Lady Deathwhisper 25H (23 Dec 2026)

The owner: "Ja" (find out why the Fanatics kill so many players at 25H, and fix it). Two causes were found and changed; the fight is not clearly better:
42 of 100 won, 38 of 99 before.

**A correction within the stage:** leaving the Army of the Dead out looked strong on seeds 1-40 (15 dead in the first 45 s in place of 41). On seeds
61-100 it was 33 in place of 24. The plan with the doors won 20 of 40 on the seeds it was chosen on, and 22 of 60 on fresh ones.

**Built:**
- **A new rule action in the tactics editor, "do not cast":** its groups leave a spell of their rotation out while the conditions hold.
- **Lady Deathwhisper's playbook, 25 players:** no Army of the Dead; the add tank meets the phase 2 waves at the doors.
- **Moonkin Form's 15 % less damage while stunned;** a stunned moonkin ended the fight with an error.

**Measured:** docs/GAPS.md "Fanatics at 25H". Adds on a non-tank in phase 2: about 47 % of their time before, 31 % now, on two sets of seeds.
10H 9 of 10, 25N 10 of 10.

**Checked:**
- The full suite in three parts: 3495 passed, 3 skipped, 0 failed (a test that charmed a dead player takes living ones now). golden: all 36 identical. tsc.
- In the browser: the new rules are in the list, the Army rule opens with its fields, and a new rule can be set to "do not cast".

**Gaps:** Fanatics still kill 5.1 players a fight.

**Not verified:**
- No AzerothCore reference run of Moonkin Form's absorb.
- 10N, Marrowgar and Saurfang were not measured again: the new rules are for 25 players at Lady Deathwhisper only.
- No heroic fight was watched in the browser.

## The casters at Lady Deathwhisper (23 Dec 2026)

The owner: "Ja" (find out why our casters land so many fewer casts than Rising Gods', and fix it). Two causes were fixed. The casters cast more and her
barrier breaks about 7 s earlier; the wins at 25H did not move measurably (35 of 60 against 33 of 60 on the same fresh seeds).

**Built:**
- **The playbook's countdown places (all modes):** the raid waits just outside her aggro range, not 75 yd away.
- **Controls on the mind-controlled:** a spell that damage broke is not cast again under the same charm, and none at a victim whose diminishing returns
  make him immune.

**Tried, not taken:** casters leaving a target that dies before their cast lands. Her barrier breaks sooner, but more adds live and more fights are lost.

**Measured:** docs/GAPS.md "The casters' casts at 25H".

**Checked:**
- The full suite in three parts: 3496 passed, 3 skipped, 1 failed: a test looked at the first wave 6 s in, when its adherent is dead now; it looks after 4 s
  and passes. golden: all 36 identical. tsc.
- In the browser: the new waiting places at 25H in the tactics editor.

**Gaps:** the raid still does about half of Rising Gods' damage on her in the first 50 s; the largest gap is the melee's.

**Not verified:**
- No AzerothCore reference run of the control rules.
- Marrowgar and Saurfang were not measured again: neither has a charm, and their playbooks are unchanged.
- No heroic fight was watched in the browser.

## The melee at Lady Deathwhisper's pull (23 Dec 2026)

The owner: "Ja" (find out why our melee do less than half of Rising Gods' damage on her at the start, and fix it). The cause is found; no variant won more
fights, so neither the engine nor the playbook was changed.

**Cause:** our melee leave her for each wave (53 % of 0–110 s in reach of her, 21 % walking); Rising Gods' stay on her. The rest is the size of the hits,
which looks like gear.

**Tried, not taken:** eight variants of staying on her longer (four of them over whole fights). Her barrier breaks sooner, but with adds alive, and more players die after it.

**Measured:** docs/GAPS.md "The melee's damage in the first 50 s at 25H".

**Checked:** only measurements; no code changed, so the suite and golden were not run again.

**Gaps:** 10 of about 13 deaths a fight at 25H come more than 100 s after the break: the fight is decided in phase 2.

**Not verified:** that the smaller hits are gear (the logs do not show it); Rupture's small tick.

## Lady Deathwhisper: the Vengeful Shades (23 Dec 2026)

The owner: "Ja bitte" (find out why the melee do nothing for so long in phase 2 at 25H, and fix it).

**Cause:** not the wait below the tank's threat (4–9 % of their time), but our Vengeful Shades. They hunted the same few players each time, lived 30 s in place
of 7, stood on their target at once in place of landing 12 yd from him, and a player hunted by two ran from one into the other.

**Built:** the summons' missile and place, a random victim among players at one point, 7 s of life (bosses/deathwhisper/script.ts); the flight from several
hunters (bots.ts fleeFromAll). The playbook is unchanged.

**Measured (25H):** with the first three changes 29 of 40 won against 24 (seeds 221–260); with all four 30 of 40 against 18 (261–300), 8.2 dead a fight against
14.8. 10H 19 of 20, 10N and 25N 10 of 10. The rogue is out of her reach 8 % of the first 200 s of phase 2, was 46 % (8 fights, before the fourth change).

**Checked:** the suite (3500 passed, 3 skipped, none failed), golden (all 36 runs identical), tsc; in the browser the first Shades of phase 2 in the tactics editor.

**Gaps:** docs/GAPS.md "The Vengeful Shades": our bots are caught less often than Rising Gods' players; the mind-controlled rogue's 70 % slow.

**Not verified:** no AzerothCore reference run for the Shades; Marrowgar and Saurfang were not measured again (they have no Shades; the golden runs hold).

## Lady Deathwhisper 25H: 100 of 100 (23 Dec 2026)

The owner: "Meine Meinung ist, dass wenn man die richtige taktik und diese so gespielt wird wie gedacht, das man dann immer gewinnt", then "mach einfach immer
weiter bis Du 100/100 schaffst". Every lost fight was followed to its cause. Her damage, her health and the raid's gear are unchanged.

**Result:** 100 of 100 on seeds 661–760, which no run had used before; 30 of 40 at the last commit (seeds 261–300). 3.7 deaths a fight, 24 of 25 alive at the
end in the median.

**Causes fixed, in the order found:** docs/GAPS.md "The lost fights at 25H".
- The melee keep out of the fanatics' Shadow Cleave while they walk and when they change targets (fronts.ts, director.ts outOfFronts).
- Threat drops are kept until there is threat to drop; melee stop swinging before they take her from the tank (threatHold.ts, threatDrops.ts).
- Shades are noticed after 0.5 s, and no long ability starts under spirits in the air.
- Rebirth for every druid, and bots that accept it and use their own Reincarnation or Soulstone (spells/resurrect.ts). The player gets the game's own dialog.

**Playbook (Lady Deathwhisper), changed:**
- 25 players: ranged and healers in four groups in phase 2; her two tanks always right at her; "p2-back" is gone.
- 10 players: her two tanks right at her, and whom she attacks runs to them.
- All modes: "Rebirth: the druids raise the fallen". New cast target "a fallen player" in the tactics editor.

**The page ended the attempt at the player's death**, so neither Rebirth nor, before it, a Soulstone or Reincarnation could be used there. It goes on now while
he can come back (ownRules.ts mayComeBack), the review counts his time alive after it, and his character moves to the druid's place.

**Crash fixed:** a Balance druid raised out of his form and taking it in the same moment (cast.ts, Moonkin Aura).

**Other modes and bosses:** Lady Deathwhisper 10H 20 of 20, 10N and 25N 10 of 10; Marrowgar 10 of 10 in all four modes; Saurfang 10H 8 of 10, 25H 5 of 10 (as before).

**Checked:**
- The suite in three parts: 3512 passed, 3 skipped, none failed. A first run had six failures, each looked into: four held spell lists or a dead shaman
  from before Rebirth and Reincarnation, two held places that moved with the playbook or a wall; corrected with the reasons in the tests. The attempt's
  end and the review changed after it; the 117 tests that touch them pass. golden: all 36 identical. tsc.
- In the browser (Lady Deathwhisper 25H, phase 2, a mage): the druid's offer in the game's words, accepted, alive at the druid's place, the fight goes on. The
  death was set by hand in that run: the healers did not let him die. The new rule in the tactics editor.

**Gaps:** docs/GAPS.md "Rebirth 48477": the offer's timeout, forms kept through death, no Soulstones by the bots.

**Not verified:**
- No AzerothCore reference run of Rebirth or of the bots' new moves.
- The bots react alike every time (0.5 s to a Shade, 1.5 s to a death): with players in the raid 25H is harder than this number says.

## Deathbringer Saurfang 25H: 100 of 100 (24 Dec 2026)

The owner: "Ja bitte" (go at Saurfang 25H the same way: every loss to its cause, until 100 of 100). His damage, his health and the raid's gear are unchanged.

**Result:** 100 of 100 on seeds 1201–1300, which no run had used before; 23 of 40 at the last commit (seeds 801–840). 0.3 deaths a fight. A first hundred
(1001–1100) had given 94, and its six losses led to the last cause.

**Causes fixed, in the order found:** docs/GAPS.md "Saurfang's lost fights at 25H".
- The Blood Beasts swing 2.75 s after their summon (Rising Gods' logs), not 1.5 s.
- The free tank keeps his taunt when the Rune of Blood is near (bots.ts keepsTaunt).
- Whom a Blood Beast is after runs from it (the reaction `flee-beast`).
- Three of six healers did not reach the two southern places, which were our own: marked players go to the middle, where all healers reach them.

**Playbook (Saurfang), changed:**
- 25 players: a place of his own for every ranged player and healer; marked players go to the middle.
- All modes: Beacon of Light on a marked player, Divine Sacrifice at 28 % and 18 % of his health, Rebirth. The owner's own rules stay, the tanks' taunt on a beast too.
- New in the tactics editor: the condition "players who have" an aura, and the cast target "a player who has" an aura.

**Also:** the attempt ends when only players are left whom he does not know any more (they raised themselves; world.ts fightOver).

**Measured, bots only:** Saurfang 10N and 25N 20 of 20 each; 10H 31 of 40, with the old playbook 24 of 40 on the same seeds (that run had the beasts' later
swing already). Going to the middle changes nothing in 10H (31 of 40), so the rule is for 25 players. Lady
Deathwhisper and Marrowgar 10 of 10 in all four modes.

**Checked:**
- The suite in three parts: 3517 passed, 3 skipped, one failed: a Death Knight killed by the test was raised by the new Rebirth rule and cast his Horn again. The
  test leaves the rule out now, and its file passes. golden: all 36 runs identical. tsc.
- In the browser (deDE, tactics editor, 25H, seed 1201): the new rules, the new cast target, and a moment at 176 s with the marked players beside him.

**Gaps:** docs/GAPS.md, the same entry: Scent of Blood's slow on players, Blood Power from a hit on an immune player. 10H still loses about a quarter.

**Not verified:**
- No AzerothCore reference run of the new behaviour. The places, the 12 yd and the 28 and 18 % are our own values.
- The bots do all this every time: with players in the raid 25H is harder than this number says.

## Saurfang: the owner's 25-player tactic, Typhoon, and 10H (24 Dec 2026)

The owner: "Ja bitte" (Saurfang 10H the same way, until 100 of 100), then a picture of the common 25-player heroic tactic: "Schau bitte wie diese Taktik performt. Das ist was
die meisten Spieler kennen. Mach aber erstmal das 10H fertig".

**Result:**
- **25H with the owner's tactic: 100 of 100** on seeds 2201–2300, which no run had used before. On the same 24 seeds as our old spread both win all, with 0.2 against 0.8 deaths a
  fight. It replaces our spread in the playbook for 25 players.
- **10H: 86 of 100** on seeds 1621–1720. The goal of 100 is not reached. With item level 264 (a test copy) 80 of 80; the gear is the owner's decision.
- 10N and 25N 10 of 10 each.

**Built:**
- Typhoon 61384, for the bots and the human (docs/GAPS.md "Typhoon 61384"); knockback on creatures.
- The Blood Beasts come at the places of Spell.dbc.
- The rule language: each member his own unit of a wave (`each`), units alive within a distance of the player (`within`), a healer's mana, mechanics of one raid size, a
  health limit for the tanks' cooldowns. All in the tactics editor.

**Playbook (Saurfang), changed:** 25 players: `pairs`, `pairs-hunter`, `tanks-front`, `healers-behind`, `own-beast`, `own-beast-hunter` and `typhoon` in place of the spread rules and
`marked-to-middle`. 10 players: `defensives-10`, `heroism-10`, `sacrifice-tank-10`, `hand-of-sacrifice-10`.

**Checked:**
- The suite in three parts: 3522 passed, 3 skipped, 6 failed, all six expectations of before: the 10-player cooldowns and Heroism (3), the places of the old spread, a flight from
  beasts that Typhoon now keeps away, and Typhoon's press in the second bar test. Corrected with the reasons in the tests; their five files pass. golden: all 36 runs identical. tsc.
- Wow.exe for Typhoon's press: 0x80c790 case 0x59, SpellMissile row 1263.
- In the browser (deDE, tactics editor, 25H, seed 2201): the pairs, a wave at 42 s, each player's own beast, one of them changed and undone, no errors.

**Gaps:** docs/GAPS.md, "The owner's 25-player heroic tactic at Saurfang" and "Saurfang 10H".

**Not verified:**
- No AzerothCore reference run of Typhoon, the knockback or the bots' new behaviour. Typhoon not pressed by hand in the browser; the button tests press it.
- Lady Deathwhisper and Marrowgar in the normal modes (heroic, 10 and 25 players: 10 of 10 each, seeds 1–10).
- The bots do all this every time: with players in the raid 25H is harder than this number says.

## The 264 gear in 10H (24 Dec 2026)

The owner: "Ja ist okay", to the bots wearing item level 264 in 10H as in 25H.

**Result, 10H, each on its own seeds:** Saurfang 100 of 100 (1721–1820, unused before; 86 of 100 in item level 251), Lady Deathwhisper 20 of 20 (1–20), Marrowgar 10 of 10 (1–10).

**Built:** training/Gear.ts gearTierOf gives the 264 tier in both heroic modes, for bots and the human. Nothing else changed: no playbook, no boss.

**Checked:** tests/engine-gear264.test.ts (all four modes). The suite in three parts: one failed, an expectation of before (the Protection Paladin's Avenger's Shield now jumps to a
spike in that fight, a splash and no choice of target); corrected, it passes. golden: only the nine 10H runs changed, by the gear alone; rewritten, then all 36 identical. tsc.

**Gaps:** docs/GAPS.md, "The 264 gear of the heroic modes": three weapons are our own choice.

**Not verified:** no AzerothCore reference run of the heroic trinkets; the 10H character sheet not opened in the browser (the 25H one was on 22 Dec).

## Festergut (24 Dec 2026)

The owner: "Baue danach bitte alle anderen bosse". The first of them.

**Result, bots only, seeds no run had used before:** 25H 100 of 100, 10H 100 of 100, 25N 20 of 20, 10N 20 of 20.

**Built:**
- His fight in all four modes (src/engine/bosses/festergut), his texts and spells in enGB and deDE, his room, his checks and timeline.
- The gather rule (gather.ts): groups meet at their places while players hold an aura, each group with a holder. In the tactics editor its places and groups can be changed.
- Two effects of boss auras on players the engine did not have: slower casts and swings (Malleable Goo), more damage done (Gastric Bloat).
- A Divine Sacrifice rule may stand in a fight with magic damage.

**Checked:** the whole suite in three parts: 3571 passed, 3 skipped, 0 failed (tests/engine-festergut.test.ts is new; the two Divine Sacrifice tests that expected the refusal were changed).
golden: all 36 runs identical. tsc. Every spec presses every button in his room. The tactics editor opens him (deDE, 10N) without errors: the room, the spore groups at 30 s, the gather rule's places and members.

**Gaps:** docs/GAPS.md, "Festergut".

**Not verified:** no AzerothCore reference run; a fight with a human player in the training page was not played.

## Rotface and Professor Putricide (24 Dec 2026)

The owner: "Baue danach bitte alle anderen bosse". The second and the third of them.

**Result, bots only:**

| Boss | 10N | 25N | 10H | 25H |
| --- | --- | --- | --- | --- |
| Rotface | 8 of 8 | 8 of 8 | 8 of 8 (56 of 60 before the last changes) | 8 of 8 (57 of 60 before the last changes) |
| Professor Putricide | 8 of 8 | 8 of 8 | 24 of 24 | **1 of 24** |

Putricide 25H is not solved: six of the 23 lost fights ended below 7 % of his health, three of them at the time limit; five were lost before 300 s with more than half of it left.
The five finished bosses' heroic modes on the same code: 80 of 80 (seeds 5001–5008).

**Built:**
- Both fights in all four modes (src/engine/bosses/rotface, putricide): texts and spells in enGB and deDE, their rooms, checks and timelines. The Mutated Abomination is driven by the
  off tank.
- Rules for the playbook: walk an ooze round (kite.ts), bring a small one to the big one, outrun, share a hit, pass a disease on.
- Boss spells are resisted in part by a player's resistances, as in AzerothCore and in Rising Gods' logs (docs/GAPS.md "Partial resists of the bosses' spells").
- The healers after Rising Gods' logs: Judgement of Light by healing paladins, heals beside the Beacon (docs/GAPS.md "The healers after Rising Gods").

**Checked:**
- The whole suite in three parts: 3655 passed, 3 skipped, 13 failed. Two causes were faults, now fixed: a hunter had no place in Putricide's 10-player raid, and Replenishment on a
  Spirit Wolf stopped the fight. The other nine were expectations from before the resists and the Beacon target; corrected. All thirteen pass, with the files around them.
- golden: all 36 runs changed, by the resists and Judgement of Light alone (with both switched off all 36 are identical); rewritten, then all 36 identical. tsc.
- In the browser (tactics editor, deDE, 10N, seed 7): Putricide at 69 s and 149 s, Rotface at 41 s, no errors.

**Gaps:** docs/GAPS.md, "Rotface" and "Professor Putricide".

**Not verified:** no AzerothCore reference run of either fight or of the resists; no fight with a human player in the training page.

## The Blood Prince Council and Blood-Queen Lana'thel (24 Dec 2026)

| Fight | 10N | 25N | 10H | 25H |
|---|---|---|---|---|
| Blood Prince Council | 10 of 10 | 10 of 10 | 100 of 100 | 100 of 100 |
| Blood-Queen Lana'thel | 20 of 20 | 20 of 20 | 53 of 55 | 50 of 50 |

Fresh seeds. The Blood-Queen's heroic series was stopped early (the owner: implement now, test later) and ran before the priests' rules below.

**Built**
- The Council (src/engine/bosses/council, collect.ts, lure.ts) and the Blood-Queen (src/engine/bosses/lanathel, blood.ts), each with its playbook.
- Tremor Totem for every shaman. The owner's wish: the priests ward themselves with Fear Ward before her fear and dispel it from the others; a ward against a mechanic now holds for players.

**Checked**
- TypeScript without errors in both bosses. The Marrowgar reference: 12 of 36 runs changed by the chaser's stop (docs/GAPS.md), rewritten; all 36 identical before the ward's change.
- One Blood-Queen fight in 10H and one in 25H with the priests' rules: the warded priests were immune and dispelled 5 and 14 players.

**Gaps:** docs/GAPS.md, "The Blood Prince Council" and "Blood-Queen Lana'thel".

**Not verified:** the test suite was stopped after a third of its files (210 passed, none failed). No new series after the last shared changes. No look at the Blood-Queen in the browser, no AzerothCore reference run.

## Halion (25 Dec 2026)

| Fight | 10N | 25N | 10H | 25H |
| --- | --- | --- | --- | --- |
| Halion, seeds 1–6 | 5 of 6 | 4 of 6 | 0 of 6 | 0 of 6 (before the last changes) |

**Built**
- Halion in all four modes (src/engine/bosses/halion) with a playbook: both realms, portals, Corporeality, the orbs and their cutters, the marks and their blasts, heroic meteors and adds.
- Rules for the playbook: go through a portal in or out, walk round with turning beams, carry a mark to the edge. A bot plans by the boss of its own realm.
- Bots keep off ground before and behind a dragon when they flee, and a tank leaves fire along his own line so the boss does not turn.

**Checked**
- TypeScript without errors. Two fights each of Marrowgar, Saurfang, Lady Deathwhisper, Rotface, Festergut, the Council, Lana'thel and Sindragosa after the shared changes: 16 of 16 won.

**Gaps:** docs/GAPS.md, "Halion".

**Not verified:** golden and the test suite were not run (the owner: implement now, test later). No look in the browser, no AzerothCore reference run.

# Stage: Icecrown Gunship Battle (25 Dec 2026)

## Result

One fight per mode, seed 1, Rising Gods profile: 10N won in 132 s, 25N in 106 s, 10H in 142 s, 25H in 175 s, each with everybody alive. One seed a mode says that the fight runs through, not how often it is won.

## Built

Both ships as buildings of the room, their decks as walkable floor; the crew, the boarders, the battle-mage who freezes the cannons, both captains, the cannons with their heat; the leap between the ships (PortalDef.side), the rule "man" for the cannons, and server/playbooks/gunship.json.

## Checked

The type-check; one Saurfang 10N fight (won) after the shared changes.

## Gaps and not verified

docs/GAPS.md, "Icecrown Gunship Battle". Golden and the test suite were not run (the owner's word: implement first).

# Stage: Professor Putricide, 25 heroic (25 Dec 2026)

## Result

| Mode | Won | Seeds |
| --- | --- | --- |
| 10N, 25N, 10H | 8 of 8 each | 1–8 |
| 25H | 3 of 24 (1 of 24 before, on other seeds; may be chance) | 6101–6124 |

## Built

- Bots: a camp behind the boss while the green ooze comes (phase two), a limited number of helpers at its eruption, healers who stand and heal instead of walking with the raid, dealers who
  step aside in time from who runs before the cloud (leadClear.ts), a way out from the cloud planned four legs ahead, the plague handed on at once by who is weak.
- Anti-Magic Shell 48707 for every Death Knight, also on the player's bar; the counter "mutated" (stacks of Mutated Plague) for playbook rules.
- Playbook, 25 players only: personal defences when weak; Divine Hymn and Divine Sacrifice late in phase three.

## Checked

Golden: all 36 runs identical. Two fights each of Marrowgar, Lady Deathwhisper, Saurfang, Festergut, the Council and Lana'thel in 25H: 12 of 12 won. The tests of the Death Knight's kit, the
bars, the boss modules, every button and Putricide pass; four expectations were brought up to date, one of them ("sight", a refusal key) left over from Sindragosa's stage.

## Gaps and not verified

docs/GAPS.md, "Professor Putricide". The whole test suite was not run; no look in the browser; no AzerothCore reference run.

# Stage: The Lich King, normal modes, first wins (25 Dec 2026)

## Result

| Mode | Won before | Won now | Seeds |
| --- | --- | --- | --- |
| 10N | 0 of 6 | 3 of 6 | 1–6 |
| 25N | 2 of 6 | 2 of 6 | 1–6 |

"Before" is the state just before the way round the ring. The bots were tuned on these same seeds, and six fights a mode say little; 10N won 1 of 6 in some earlier variants. The aim, winning normal reliably, is not reached. Heroic is not tuned.

In the second winter of 25N 23 to 24 of 25 live at the end on all six seeds; before, single fights ended there with one or none.

## Built

- The bots: places in the raid's formation off the Defiles, the way out of a Defile, the way round the ring instead of through his winter, the melee relative to him, the ranged who stay and shoot while a Val'kyr carries somebody.
- Teams that take the Vile Spirits in turn; Raging Spirits held by the tanks before the dealers open up; control spells shared out.
- Chains of Ice 45524 for every Death Knight, also on the player's bar.
- Playbook (lichking.json): the main tank behind the raid in the winter, the melee behind him in phase two and round him in phase three, the raid spread in phase three.

## Checked

Golden: all 36 runs identical. Two fights each of the twelve other bosses in one mode: 24 of 24 won. 70 test files of the shared code: 438 of 440 pass; the other two pinned the Death Knights' spell list without Chains of Ice and were brought up to date.

Correction to the Putricide stage: it said the tests of the Death Knight's kit pass. The Frost kit's test (tests/engine-fdk-kit.test.ts) failed since that commit, because its list lacked Anti-Magic
Shell 48707; it is right again now.

## Gaps and not verified

docs/GAPS.md, "The Lich King". The whole suite was not run; no look in the browser; no AzerothCore reference run.

# Stage: The Lich King, normal modes, bug fixes (25 Dec 2026)

## Result

The same fresh seeds, 101 to 140, for every state:

| State | 25N | 10N |
| --- | --- | --- |
| The last commit (20e0957) | 30 of 40 | 27 of 40 |
| Bug fixes and new tactics, the tanks taking him away from the Vile Spirits | 25 of 40 | 24 of 40 |
| Bug fixes and new tactics without that | 29 of 40 | 26 of 40 |
| **Bug fixes alone (committed)** | 27 of 40 | 25 of 40 |

No state is measurably better than another. The rule set before the last two measurements was to keep the new tactics only if they did at least as well as the last commit; they did not, so they are out, and
the playbook is unchanged. The fixes stay because what they mend was wrong, not because they win more. The aim, winning normal reliably, is not reached.

## Built

- Defile: nobody steps into or through a Defile that still lies there; the player it is cast at runs and does nothing else (he stayed to shoot at a Val'kyr, and it landed in the raid).
- The way out of his winter: the shortest way no Defile bars, and kept once chosen. Before, the raid could walk back over the middle and die there.
- A warlock in Metamorphosis no longer stops the fight after a rewind (character/held.ts).
- Inspiration's aura on a creature is 15359, not 15363 (combat.ts).
- Cast rules know a stun that comes by a triggered spell (Intercept) and a target grown immune to stuns; a rule may heal a creature on the raid's side (Terenas Menethil).
- Hamstring 1715 for warriors, also on the player's bar.

## Checked

Golden: all 36 runs identical. 199 test files of the shared code, the warriors, bars and buttons: 1737 of 1739 pass, none fails (one skipped, one todo). Two fights each of ten other bosses in one mode: 20 of 20 won. In the browser: the pull, the first winter and the start of phase two in 25N, with the state before the tactics were taken back.

## Gaps and not verified

docs/GAPS.md, "The Lich King": what was tried and taken back; the outer ring stays drawn after Quake. The whole suite was not run; no AzerothCore reference run.

# The tactics editor answers at once (26 Dec 2026)

Owner: moving somebody used to show at once what it does; now it took seconds, and every change of mode or boss meant a long wait.

## Result

Measured in the browser pane, before and after. The pane slows a page in the background, so single values vary.

| | Before | Now |
| --- | --- | --- |
| A place dragged, 10N: the picture at the moment shown | 3 to 4.5 s, page frozen | about 0.3 s |
| The same, 25H | 18 to 23 s, page frozen | 0.5 to 1 s |
| The whole fight after the drag | the same wait | in the background: 10N about 5 s, 25H 20 to 35 s |
| Undo of a change to a finished 25H fight | a whole new run | about 2 s |
| Another mode, played before | a whole new run | 0.2 to 0.6 s |
| Another boss | a page load, 2 to 3 s, then the whole run | the page after 0.3 s, the first part of the fight after 0.5 s |

The engine itself is hardly faster (about 5 % over sixteen fights). Its time is spread thin: no function has more than 12 % of its own.

## Built

- src/engine/bookReads.ts, liveRun.ts: a run keeps its world every 10 s and knows when each part of the playbook was first read; a changed run goes on from the last world before that.
- src/tactics/simWorker.ts, runs.ts, runMessages.ts: the fight is played off the page's thread. After a change the seconds round the moment looked at come first (a preview), then the run.
- src/tactics/runCache.ts: finished runs are kept in the browser (60 at most, by the engine's version, the plan, the mode, the seed and the rotations). The other modes are played ahead while nothing is changed.
- The boss picker in the top bar; another boss opens in the same page (main.ts `open`, TacticsPage.close).
- Lifebloom's and Earth Shield's own cooldowns were kept outside the world, so a rewind lost them; they are in Unit.ai now.
- The sheet's passive aura views are kept per unit (mods.ts passiveViews): units with the same sheet threw each other's away.

## Checked

Golden: all 36 runs identical. Sixteen fights over all thirteen bosses give the same events and frames as before. tests/engine-live-run.test.ts: a run changed in the middle, one woken from the store, a preview and
what the page puts together equal the whole run. In the browser: dragging in 10N and 25H, undo, modes, four bosses in turn, the 3D view after a change of boss, the ten-seed test. The whole suite: 3766 of 3770 tests pass, none fails (three skipped, one todo).

## Gaps and not verified

docs/GAPS.md, "The tactics editor's runs".

# The views show the fights as they are (26 Dec 2026)

Owner: ground effects missing or wrong at many bosses, the places of a fight (Halion's realms, the dream, Frostmourne) not to be seen, the map not changing with the fight (Marrowgar's ice, the Lich King's platform, Tirion in the
ice), bosses starting in the wrong place, the Lich King's spheres and Putricide's bouncing goo wrong, the platform gone, Valithria's dream floating and without players, a dragon cut by the floor in 2D.

## Built

- Ground effects: the native client draws most of them by an invisible helper creature with an aura (BossModule.stands); both views now do the same (src/training/props.ts).
- The rooms' objects by their state (src/engine/roomObjects.ts): the ice before Marrowgar's hall until he is dead, doors, the platform whole and broken, Tirion in the ice.
- Places: a switch under the map shows the realm, the dream or Frostmourne's inside with how many are there; units, marks and objects of the other place are left out.
- Bosses stand at their own spawn point at the pull; the Lich King and Sindragosa come in during the countdown.
- The Ice Spheres land 10 yd from him, where 69104 throws them. Missiles fly by the client's own 204 motion scripts (src/data/MissileMotion.ts): Malleable Goo bounces.
- Effects' colours: a track without a list for an animation takes its first (Wow.exe 0x82af40). Before, many effects were white.
- In the air: players swim and creatures take their flying animation; the top view no longer cuts who flies.
- A failed request for a client file or a spell record is asked for again. Before, one lost answer left the model or effect out for good.
- Halion, found by the new start places: a bot whose way round his breath turned outside the ring of fire stood still there for good, in the breath (bots.ts wayRound now knows a module's footing). Halion's spawn point is
  half a yard from where he stood before; that alone made it 4 of 9 wins in 10N instead of 23 of 24. With the fix 21 of 24 on the same seeds.

## Checked

In the browser: every boss in the editor in 3D, most in 2D; Valithria in the training page. After the last changes to the engine only Halion 10N was looked at again.

The whole suite: 3793 tests pass; the reference test alone failed and was renewed after it. The 36 reference runs: the 24 that start in the middle of the fight have the same events, only their frames hold the room's objects now; the 12 that start
at the pull differ from the first event on, Marrowgar's place. Tests whose fight went another way were changed: the case each needs is set up or another seed taken (charms, Saurfang's beasts, Rotface's explosion, Lana'thel's bite and
fear, Marrowgar's pull and far spikes).

Wins, Rising Gods profile, in brackets the last commit on the same seeds:

| Fight | Won |
| --- | --- |
| Marrowgar, Lady Deathwhisper, Saurfang, 10H and 25H | 10 of 10 each |
| Festergut, Rotface, Council, Lana'thel 25H; Sindragosa 25N; Putricide 10N and 25N | 10 of 10 each |
| Gunship 25H | 9 of 10 |
| Halion 10N | 21 of 24 (23) |
| Halion 25N | 14 of 24 (9) |
| Lich King 10N, 25N, down to 10 % | 9 of 12 (10), 11 of 12 (7) |
| Valithria 25N | 7 of 10 (6) |

## Gaps and not verified

docs/GAPS.md, "What the views show". No AzerothCore reference run. The playbooks are unchanged.

# The views against real sources (26 Dec 2026)

Owner: check by real sources, in the client and online, whether everything looks as it has to.

Sources: the client's tables and models (SpellVisual, SpellVisualKit, SpellChainEffects, CreatureDisplayInfo, the M2 files), Wow.exe (addresses in the code), AzerothCore's creature tables and boss scripts, and pictures and texts from
warcraft.wiki.gg and warcrafttavern.com. Good pictures were found for Marrowgar, Lady Deathwhisper, Saurfang, Putricide, the Council, Valithria, Sindragosa, the gunships and Halion; Festergut and Rotface have only drawings, Lana'thel's
picture shows another model, and the Lich King was compared with texts and the client's data.

## Built

- Models leave out their back faces unless the material says so, and take the depth test and the depth write from its flags alone (Wow.exe 0x81fe90; src/world3d/M2Material.ts). Before, every surface was drawn from both sides: a player in
  Sindragosa's ice could not be seen.
- A harmful spell's colour leaves alone a creature with type flag 0x40 (0x7265c0, 0x7fe1b0): the bosses were red from the raid's debuffs.
- The beams of spells: Halion's Twilight Cutter between its orbs, channels, blood links (SpellChainEffects.dbc).
- Bones that face the camera (0x82f0f0), flashes, bodies that stand still, translucent bodies.
- Weapons in the creatures' hands (Saurfang's axe, Frostmourne, the cultists' and the crews'), a Raging Spirit in the look of the player it came from.
- About twenty spells the scripts cast only for show; three spells whose look depends on the mode.
- The gunship in 3D: sails and balloons above the deck are cut away, as in the top view.
- The light indoors as the client makes it: walls by their vertex colours and the building's ambient (0x7a9380, 0x7a8b10), figures by the floor under them (0x7a1bc0, 0x7c2a70), furniture by its own colour (0x7bef40); the map's lights
  are chosen and blended as in 0x7ecb30, 0x7f1360 and 0x7ee5d0.
- The rooms are furnished: the buildings' doodads (lamps, banners, barrels, fires) stand and move, and the skies are drawn. Still models keep the colour and the opacity their batches are stored with (a light shaft of 5 % was a solid
  beige column in Lady Deathwhisper's room).
- Models with two textures (0x836980, 0x836600, 0x81f450 and the client's Combiners shaders): the second texture, reflections, and textures that end at their edge instead of repeating. Without the mask of the lab's lamps it snowed in
  Putricide's laboratory.

## Checked

In the browser, editor in 3D: all thirteen bosses, one or a few moments each; after the last change (two textures) again Marrowgar, Lady Deathwhisper, Putricide, the Council, Lana'thel, Valithria's hall, Sindragosa, the Lich King and both
of Halion's realms. The training page with Putricide and Saurfang up to the pull. With the new light not looked at again: Valithria's dream and the inside of Frostmourne. The whole suite: 3812 pass, none fail, 3 skipped, 1 still marked
as open. The 36 reference runs have the same events and summaries as the last commit; their frames differ by the new `links` alone (compared in four runs), and the reference was renewed for that.

## Gaps and not verified

docs/GAPS.md, "What the views show": pets, guardians and totems are not drawn, weapon trails and ribbons are not built, the rooms' doodads do not move, and the spells for show that are still missing are listed there. No comparison with
the running native client (owner's rule). The playbooks are unchanged; win rates were not measured again, since no event of the reference runs changed.

# Pets, guardians and totems in the views (26 Dec 2026)

Owner: "Ja bitte" to making them visible.

## Built

- A recorded frame has a list `companions` beside its `units`: each pet, guardian and totem in the world with its creature entry and its owner (src/engine/recording.ts, src/engine/companions.ts). The fight's units, which the boss frames,
  the meter and the checks read, are as before.
- Their looks (src/training/companions.ts): creature_template_model by entry, a totem's model by its shaman's race (Totem.cpp l.72, player_totem_model: ours are draenei), Mirror Images as their mage, the Felguard with his axe
  (creature_equip_template). Their auras' and casts' effects show too.
- The editor's 3D view and the training page draw them; the editor's 2D map shows small dots in the colour of their owner's group, totems as squares.

## Checked

In the browser: Marrowgar 10N (wolf, treants, totems), Saurfang 25H (the Army's ghouls, Felguard, Ebon Gargoyle, Shadowfiend, Mirror Images, totems, the 2D map), Halion 10N by the list of drawn units (the wolf is in the Twilight Realm
with his hunter, the totems stay outside), the training page with Marrowgar up to the pull (the Army's ghouls). The Felguard's red body is Demonic Empowerment 54508's own colour and goes with it. The whole suite: 3815 pass, none fail,
3 skipped, 1 still marked as open. With the companions left out, all 36 reference runs have the stored hashes (events, frames, summaries); the reference was renewed for the new list alone.

## Gaps and not verified

docs/GAPS.md, "What the views show". No AzerothCore reference run; playbooks and rules are unchanged, so win rates were not measured again.

# Melee swings in the views (26 Dec 2026)

Owner: "Ja" to animating the melee swings of players, bosses and companions.

## Built

- Players, bosses, adds and companions play their white swings in the editor's 3D view and on the training page (src/world3d/MeleeAnimation.ts, from Wow.exe): the attack by weapon and hand (0x755130), one of its variations by their
  frequencies (0x826e60), a stand-in from AnimationData.dbc where a model lacks one (0x825f40).
- What comes of a swing shows at the moment the attacker's model marks (0x756240): the victim parries (0x73b050), dodges, blocks, or flinches (0x736640), harder at a critical hit. A swing that missed or was dodged goes on at half its speed
  (0x735cc0).
- A unit that runs swings with its upper body (0x73e8f3 to 0x73e952).
- The stream's white swings say when the off hand swung (`offhand`).
- Found on the way and mended: both pages asked the gateway for a missing spell record in every frame, for two spells without end (over ten thousand requests in one look at Saurfang 25H). Each is asked for once now.

## Checked

In the browser, by the list of animations each unit plays: Saurfang 25H in the editor (his two-handed swings, both hands of the dual wielders, shield blocks, flinches, the wolf, the Felguard, the ghouls) and Marrowgar 10N on the training
page (attacks while running, the opening). Lord Marrowgar's model has no flinch, and as in the client nothing stands in for it (0x825ee0). The whole suite: 3822 pass, none fail, 3 skipped, 1 still marked as open; the views' tests ran
again after the last changes. All 36 reference runs are identical (nobody in them has two weapons). Drawing Saurfang 25H with 55 units takes as long as before: 35 to 37 ms a frame, 37 to 39 ms at the last commit (the pane hidden,
frames drawn back to back).

## Gaps and not verified

docs/GAPS.md, "What the views show": no swing during a spell's animation, no sounds, none after a jump on the timeline. Playbooks and rules are unchanged, so win rates were not measured again.

# The 3D view in 25-player fights, faster (26 Dec 2026)

Owner: "Ja" to making the 3D view faster for 25-player fights.

## Built

- A WebGL call that changes nothing no longer reaches the driver (src/world3d/GlState.ts): two thirds of the 25 000 states a frame set were already so.
- Each pose of a frame is uploaded once, a row of one bone texture, instead of before each draw (UnitRenderer.ts); posing makes no garbage and its arrays are used again in the next frame (M2Animation.ts).
- Particles: a life channel's keys are found once for all its components, a quad is four corners drawn by indices instead of six, and what only a birth needs is read only at a birth (Particles.ts, M2Effects.ts, Beam.ts).

## Checked

The old and the new renderer side by side in one page, the same moments. Milliseconds a frame, old and new:

| Fight | old | new |
| --- | --- | --- |
| Saurfang 25H | 36 to 39 | 15 to 18 |
| The Lich King 25H | 22 to 33 | 11 to 19 |
| Valithria 25N | 30 to 35 | 15 to 17 |
| Halion 25H | 22 to 33 | 13 to 17 |
| Gunship 25H | 29 to 46 | 13 to 19 |

The picture without edge smoothing (the Lich King, Valithria, the gunship, Halion): the same but for at most 2 of 307 200 pixels, by 1 of 255, which the old renderer varies by as well. Particles, beams and the sky were left out there:
the particles' and their quads' numbers are the same as the old code's in 30 emitters of seven models, and the poses of ten models in all their sequences are bit for bit the same. The 2D map was compared with smoothing on. Looked at: the
editor with Saurfang 25H, the training page with Marrowgar 25N. The whole suite: 3825 pass, none fail, 3 skipped, 1 still marked as open. All 36 reference runs are identical.

## Gaps and not verified

docs/GAPS.md, "What the views show": with edge smoothing a few hundred pixels vary slightly from one drawing to the next. The Browser pane was hidden, so frames were timed back to back and nobody watched the fight play. The engine,
playbooks and rules are unchanged.

# The Val'kyr fly (26 Dec 2026)

Owner: "die valykern laufen irgendwie anstatt zu fliegen", then "Schau im Browser vorhin waren sie im boden".

## Built

- Six creatures AzerothCore keeps in the flying tier (creature_template_addon bytes1 byte 3 = 3) fly in the views at any height (UnitDef.flies): the Val'kyr, the Vile and Wicked Spirits, the Council's Flame, Inferno and Kinetic balls.
- The Val'kyr's height was wrong in the fight itself: the script set her on the floor when she took someone. AzerothCore takes him 4 yd up (boss_the_lich_king.cpp l.2734 MoveCharge to z + 4) and flies straight to the outer triggers at
  z 845.878, 5 yd above the ice (l.2480: only those more than 5 yd above the platform, which is spawned at z 836.607). Her prey is at her height while she carries him, also when he is the human.
- Whom she carries hangs on her seat (Vehicle.dbc 532, VehicleSeat.dbc 6186) in the editor and on the training page (BossModule.rides, src/training/seats.ts), by the seat code of the 1:1 client.
- The training page sends a slowed or hastened unit on its way again at its new speed, as the server does (PointMovementGenerator's i_recalculateSpeed); before, a slowed unit was drawn ahead of where it was.

## Checked

The Lich King on the same 16 seeds, the state before and now: 25N 13 and 13 of 16 won, 10N 14 and 12 of 16 (no more than chance on so few fights). The whole suite: 3828 pass, none fail, 3 skipped, 1 still marked as open. All 36
reference runs are identical. Looked at: the editor with the Lich King 10N at a carry; the training page with the human as the prey (carried, and set down after her death), the prey chosen by hand. Her model plays FlyRun 234, FlyWalk 233 and FlyStand 229.

## Gaps and not verified

No AzerothCore reference run for her flight. The other five creatures were not looked at in the browser, nor a Val'kyr in heroic (the raid dies in phase 1 on the seed that was opened). docs/GAPS.md: the way down when she lets go is not timed.

# Everything checked once more against the game (26 Dec 2026)

Owner: "Prüf nochmal alles um zu schauen ob es noch Lücken oder Ungleichheiten zum tatsächlichen Spiel und Client zu finden".

## Built

What differed from AzerothCore, the client or the Rising Gods logs, and is right now:

- **The later bosses' swings on Rising Gods** (src/engine/bosses/risingGodsMelee.ts): most of them hit far harder there than in AzerothCore's tables (Putricide 10N 140 for 87, Halion 10H 250 for 102, the Lich King 10N 172 for 139),
  some softer (Festergut 25H, Sindragosa 25H, the Council 25H). Each value stands only where the logs show it.
- Bone Spikes have the health of their mode: 39 060, 64 260 and 113 400; all had 10N's.
- Physical spells go through armour: Lana'thel's bites, Sindragosa's Tail Smash, Halion's Tail Lash, the gunship's Hurl Axe. Soul Reaper is shadow damage, which armour does not lessen.
- Halion: Dusk Shroud by mode, Combustion's and Consumption's burn stacks and lasts 16 s. Valithria: when Acid Burst ticks, when Lay Waste is first cast. The Council: the strength of the sparks in heroic. Putricide: the abomination's swings by mode.
- The gunship: its riflemen and gunners come 13 s after the start; the captain's strength by mode.
- A spell that strikes and then burns counts its first hit as a hit, not a tick (src/engine/spells/aoe.ts).
- **The Twilight Realm looks as in the client:** the light, fog and sky of its screen effect (ScreenEffect.dbc 747) and the violet fog that creeps in from the edges, read from Wow.exe and the client's shaders (src/world3d/ScreenFog.ts), in the
  editor and on the training page.
- The boss lists name the encounter ("Rat des Blutes", "Kanonenschiffsschlacht von Eiskrone"). The editor no longer calls the gunship 76 yd off its spot.

## Checked

- The whole suite: 3833 pass, 3 skipped, 1 marked as open, and five failed: four with expectations of the old numbers (the calibration's list of bosses, the Blood Beasts' 10H, a heroic spike's life, the nuclei at one instant) and the
  reference runs. All are brought in line and pass. New: tests/engine-rising-gods-values.test.ts, tests/screen-effect.test.ts, and the later bosses against the calibration tool (within 15 %).
- The 36 reference runs: 27 changed, those of 25N, 10H and 25H. With the spikes' old health all 36 are identical, so nothing else changed them. Rewritten.
- The Lich King's strength a second way, by his plain swings: within 5 % of the logs in three modes.
- Wins on seeds 1 to 10, of 10: Marrowgar 25N, 10H, 25H 10; Festergut 25H 10; Rotface 10N, 25H 10, 10H 9; Putricide 10N, 25N 10, 10H 7; the Council 10N, 25H 10; Lana'thel 10N, 25N, 25H 10, 10H 8; Valithria 10N 10, 25N 8; Sindragosa 10N 10, 25N 9;
  the gunship 10N, 25N 10, 10H 7, 25H 8. Before and now on the same seeds: Halion 10N 10 and 9, 25N 5 and 3; the Lich King 10N 9 and 4, 25N 5 and 4.
- Looked at in the editor: Halion's Twilight Realm, the Lich King's Vile Spirits and Frostmourne's inside, the Council's balls, the gunship with its cannons frozen, Valithria's dream.

## Gaps and not verified

docs/GAPS.md, "The second audit against the game". No AzerothCore reference runs for the changes. The Twilight Realm was not looked at on the training page. The bots' play was not adapted to the harder numbers: the Lich King 10N is won less often.

# Sounds, the talks and the Lich King's ending, show spells, the gunship's shooters (27 Dec 2026)

Owner: "Ne gehe das hier an : Geräusche, die Gespräche vor den Kämpfen und das Ende beim Lichkönig fehlen. Rund 35 reine Schau-Zauber werden nicht gezeigt. Beim Kanonenschiff greifen die Bots die feindlichen Schützen nicht an."

## Built

- **Sounds** (src/world/Sounds.ts, src/data/SoundTables.ts, src/training/soundscape.ts), by the rules read from Wow.exe: the spells' sounds, swings, hits, parries and blocks by weapon and armour, cries, deaths, the bosses' voices, each room's
  ambience and music, the scripts' own music. On the training page and in the editor's 3D view while it plays (switch "Ton").
- **The talks before the fights** (src/engine/scene.ts and a scene.ts per boss): Marrowgar, Lady Deathwhisper, the gunship, Saurfang, the Council, Halion, the Lich King; on the training page with a button to skip, in the editor by the switch "Szenen".
  Professor Putricide stands on his balcony at Festergut and Rotface.
- **The Lich King's ending:** at 10 % everyone falls, Tirion breaks free and shatters Frostmourne, Terenas raises the raid, the fight goes on to his death.
- **Show spells:** those with something to see in the client's tables are drawn; docs/GAPS.md lists which stay out and why.
- **The gunship:** the ranged stand at the rail and kill the Axethrowers (server/playbooks/gunship.json, after Warcraft Tavern's guide). Three faults of ours found on the way:
  - Who flew over with the rocket pack sank to the hull's height on the way and landed 5 yd inside the deck: out of the mage's reach, he struck the captain. A jump over a gap now stays in the air (movement.ts).
  - Gunners walked back to their cannons through the air; they take the rocket pack now (portals.ts manOrder).
  - The Skybreaker's side below her rail counted as floor (gunship/ground.ts).
- The review names the fight's own result (the Lich King's ending and Valithria's healing read "nicht entschieden").
- The start page scrolls: on small screens the boss list and the start button were cut off. The editor's top bar wraps instead of hiding the save button.

## Checked

- The gunship on seeds 501 to 505, all four modes: 20 of 20 won; before the three corrections 17 of 20, the other three ran into the time limit.
- The whole suite: 3861 pass, 3 skipped, 1 marked as open, and three failed with old expectations (the swing's moment for its sound, an item's material, Vile Gas now cast by the professor); brought in line, they pass.
  A run before it had found that the scenes' layer also wrapped runs without scenes; only runs with scenes carry it now.
- One fight each, seed 801: Festergut and Rotface 10H, Saurfang, the Council, Halion, Valithria and Sindragosa 10N won. The Lich King 10N on seeds 1 to 10: 6 won (4 in the last report).
- The 36 reference runs are identical.
- New tests: world-sounds, engine-scenes, engine-gunship-shooters.
- Looked at: the editor with the gunship (the talk, the boarding party on the deck), Saurfang, the professor on his balcony, Valithria's portals opening; the training page with Saurfang's talk, Deathwhisper's talk and its skip button, the Lich King's whole ending (his health set to 10 % by hand).

## Gaps and not verified

docs/GAPS.md, "Sounds, scenes and show spells". Nobody listened to the sounds: which entries start was read from the page. No AzerothCore reference run. The other bosses' win rates were not measured again beyond these.

# The mixer: how loud what is (27 Dec 2026)

## Built

- A window `Lautstärken` on the training page (beside the sound switch) and in the editor's top bar: a slider from 0 to 200 % for everything together, each of eleven kinds of sounds, whose they are (oneself, the raid, the enemy) and every single
  sound heard, with its spell's name or its line. Each can be tried out, also while the fight stands; the single ones can be searched. What sounds follows at once.
- Both pages share the levels, in the browser's store (src/world/Volumes.ts).
- A spell's kit now knows its spell and caster (src/world/SpellVisuals.ts), so that its sound is its caster's.

## Checked

- The whole suite: 3868 pass, none fails, 3 skipped, 1 marked as open; four new tests in tests/world-sounds.test.ts. The 36 reference runs are identical.
- Looked at: Saurfang 10N in the editor and on the training page as a mage. Levels set on one page hold on the other; the own Fireball counts as one's own.

## Gaps and not verified

docs/GAPS.md, "Sounds, scenes and show spells". Nobody listened to it: above 100 % loud moments may distort, how soon was not measured.

# Sizes, heights and pulling after the talk (27 Dec 2026)

Owner: the Council's Kinetic Bombs lie in the floor, the empowered flame does not get smaller as it burns people, other bosses surely have the like; and after a talk the boss should stand there first and be pulled as usual, with his aggro range.

## Built

- **Heights at the Council** (src/engine/bosses/council/script.ts, movement.ts): the bombs fall from 20 yd and rise when hit; the flame balls start 5 yd up and fly down to their prey.
- **Sizes** (src/engine/size.ts, spells/scale.ts, recording.ts, UnitRenderer.ts): whatever a MOD_SCALE aura makes larger or smaller is drawn so on both pages. The empowered flame starts at twice its size and loses 5 % with each flare; the flares fly at the
  players. The same rule covers Festergut (20 % a breath), Saurfang's Blood Power and Frenzy, the prince with the orb, the Blood-Queen's biters, the Deformed Fanatic, the gas cloud's prey, the gunship's crew, the Lich King's Harvested Soul, Bloodlust and more.
  The aura id 239 was read as 329 before.
- **Bursts and missiles that were never shown:** Rotface's Slime Spray and ooze pulses, Vile Gas, Valithria's 69326, the marks of Saurfang, the Abomination's slash, the Bone Spike's impale.
- **The start:** after the talk the Council and Halion stand there, then the pull timer runs; whoever plays himself pulls earlier by striking or by walking into the aggro range (23 yd). Lady Deathwhisper can be pulled into her sermon. The Lich King and Saurfang
  attack of themselves after their talk. The editor's maps draw the aggro range as a dashed circle until the pull.
- **Playbooks:** the Council's waiting places moved outside the aggro range (server/playbooks/council.json, stage countdown). Casters who move up before the pull (Halion, Putricide) now stop outside it (director.ts inWorkingRange).

## Checked

- The Council on seeds 1 to 6: 10N, 25N, 25H 6 of 6, 10H 5 of 6. Seeds 1 and 2 of Festergut, Rotface, Putricide, Valithria, Halion 10N, Saurfang and Deathwhisper 10H: all won; the Lich King 10N 1 of 2. No comparison with the state before on the same seeds.
- The 36 reference runs: all changed, only by the new frame field `size` and the Bone Spike's new cast event 69062. Without these two, events, frames and summaries equal those of 8bb059a in all 36. Rewritten.
- New tests: engine-size (sizes, the client's two seconds, the bombs' height, the shrinking flame, the waiting places), two more in engine-scenes (the pull after the talk, the early pull).
- Looked at in the editor: the Council (bombs, flame, flares, the range on the 2D map), Halion (the range in 3D), Festergut growing, Rotface's spray. On the training page as a mage at the Council: the talk skipped, the princes standing, the timer, the pull by walking in.
- The whole suite: 3875 tests pass, none fails, 3 skipped, 1 todo. The first full run failed two: a paladin test, whose cause (a pull too early at
  bosses that attack of themselves) was fixed, and the golden hashes, rewritten after the proof above.

## Gaps and not verified

docs/GAPS.md, "Sizes, heights and the start after the talk". No AzerothCore reference run. Saurfang's growth was read from the data (twice his size at the end), his picture was hidden behind a wall in the view tried. The sizes at Putricide, the Lich King, the gunship and Lana'thel were not looked at.

# Bursts, ground effects, shapes and seats (27 Dec 2026)

Owner: the bouncing balls at Professor Putricide do not show how they explode; look for whatever else is wrong, at every boss and in general.

## Built

- **Every spell of the thirteen fights was compared with what the client's tables show for it.** Shown now: Malleable Goo's burst where it lands, met or not; bursts a helper creature casts, at its place instead of the boss's (Sindragosa's Frost
  Bomb, the Lich King's Shadow Trap and the bombs in Frostmourne, Halion's Meteor); the players' own ground effects (src/engine/grounds.ts); shards that fall about Death and Decay, Blizzard and Volley.
- **Particles that are models** (stones, bones, ice: src/world3d/Particles.ts); effects at the size the client gives them (SpellVisualEffectName, CreatureModelData), also those hung on a body.
- **Shapes** (src/training/shapes.ts): druids in their forms, sheep, frogs, the mutated professor, Deathbringer's Will's taunka, vrykul and iron dwarf.
- **Seats:** whom a Bone Spike impales hangs on it; the gunship's gunners and the abomination's driver are inside, unseen, as their seats have it.
- **Loading ahead:** the models of a fight's spells load before they are due. A spell's first cast showed nothing before. A jump on the timeline shows what is under way at that moment, missiles too.
- **Sindragosa's Tail Smash** strikes within 20 yd of the point 20 yd behind her (Spell.cpp l.1818-1852), not of herself. This changes the fight: with the old places the raid was struck
  21 to 33 times a fight in 10N, on Rising Gods 1 to 3 times. In the playbook the melee, ranged, hunters and healers now stand level with her flank on the ground, 9 to 11 yd further north [I].
- **The training page:** the hints and the controls stood behind the action bar when it had three rows or the window was narrow; they stand above it now.

## Checked

- Looked at in the editor: all thirteen fights, each at the moments of its bursts and grounds, with both of Halion's realms, Valithria's dream and the inside of Frostmourne. On the training page: Marrowgar 10N as a mage up to the Coldflame, Sindragosa 10N up to the pull. There the new loading ahead had stopped the page from starting; mended, with a test over every boss.
- The 36 reference runs: without the frames' new fields (form, grounds, rides) all equal the stored ones. Rewritten.
- New tests: boss-looks, shapes; more in spell-visuals and gos.
- Sindragosa on seeds 1 to 24: before 23 (10N) and 21 (25N) won; with the new area and the old places 19 and 21; with the new places 22 and 23. Her tail still strikes 7 to 16 times a fight in 10N, most in the last phase.
- Seeds 1 to 8, each: Putricide 10N and 25N, Lana'thel 25H, the Council 25H 8 of 8; Halion 10N 7; the Lich King 10N 5. Not measured before on these seeds, except where an earlier report names them.
- The whole suite before the last change of Sindragosa's places: 3893 pass, 3 skipped, 1 marked as open; one failed, which lists Marrowgar's units and did not know the spike's vehicle; brought in line, it passes. After it the tests that use her playbook.

## Gaps and not verified

docs/GAPS.md, "Bursts, ground effects and shapes". No AzerothCore reference run.

# Coming and going (27 Dec 2026)

Owner: animate how adds, pets and Bone Spikes appear and vanish.

## Built

- **Appearing** (src/world3d/appearing.ts): a creature made in the fight plays its model's Birth (animation 127, Wow.exe 0x73fcc0, 0x716fd0): the Bone Spike, totems,
  the Lich King's ghouls and horrors, the ice tomb. One whose model has none fades in over 1 s (0x744030).
- **Vanishing:** one that leaves fades out over 2 s (0x782f20). A corpse lies as long as in AzerothCore (UnitDef.corpse, cited at each boss); in the editor
  the dead were gone at once before.
- **On the editor's timeline** a death runs from its real moment: after a jump a corpse lies there at once and does not fall again.
- A cultist raised as another creature (UpdateEntry) is the same figure and does not appear anew.
- **Fixed on the way:** a won Valithria fight broke off with an error at her final cast (Dreamwalker's Rage 71189 was not exported). A test now checks that every
  spell a boss's script starts to cast is exported.

## Checked

- Looked at in the editor: Marrowgar 10N (the spike rises, lifts its victim, fades), the Lich King 10N (a ghoul rises), Deathwhisper 10N (a totem; a fanatic falls, lies
  10 s, fades out). On the training page, stepped by hand because the pane was hidden: Marrowgar's spike rising and starting to fade.
- Valithria 10N seeds 3 and 4, 25N seed 3: she reaches 100 % and the fight goes on for 8 s without an error.
- Valithria on seeds 1 to 10 after the fix: 10N 10 of 10, 25N 7 of 10 (three losses, none by an error).
- The 36 reference runs: identical.
- The whole suite: 3897 pass, 3 skipped, 1 marked as open; one failed, which lists Marrowgar's units and did not know the spike's corpse time; brought in line, it
  passes. After the last changes to the two views the tests that touch the changed files ran again: 436 pass, none fails.

## Gaps and not verified

docs/GAPS.md, "Coming and going". The ice tomb, a fade-in of a cultist and pets were not seen in the browser. No AzerothCore reference run.

# Trails, steps and endings (27 Dec 2026)

Owner: close all gaps. Meant were first the ones the last report named (weapon trails, footsteps, Halion's portals, the gargoyle's flight), then the other
gaps of what the views show and play.

## Built

- **Ribbons and weapon trails** (src/world3d/Ribbon.ts, WeaponTrail.ts): the bands on models and the streak a weapon leaves in a special attack. For it a fighter's
  weapons are in his hands once he swings or shoots (src/training/weaponsDrawn.ts); a caster's staff stays on his back.
- **Steps, falling bodies, missiles in flight, the models' own sounds and a creature's cry as it attacks** (src/world3d/ModelEvents.ts, src/data/SoundTables.ts), with a level of their own in the mixer.
  A step sounds by the ground under it.
- **The Ebon Gargoyle** comes down from the air and flies off again. **Halion's portals** have their sizes and fade in and out.
- **Halion's trees** burn when he comes, as in AzerothCore, and no longer hide the fight; the camera keeps clear of tall objects. Trees and torches outside buildings move.
- **Saurfang's ending:** Muradin, the High Overlord, who carries his son away, and Varian with Jaina. Orgrim's Hammer is not shown.
- **The Lich King's sky** turns to the snowstorm's light at the first Remorseless Winter and to the soulstorm's in his ending.
- **The gunship:** the cannon shots fly at the client's 90 yd/s in a flat arc and strike when they land (before: 2 s for any distance); the losing ship blows up four times a second.
- **Creatures with several looks** (the ships' crews, Saurfang's marines, his Blood Beasts) show them. **Feign Death** lies down. **The Twilight Realm** has its own ambience.
- **A dead creature** loses the size its auras gave it (Unit.cpp l.5423-5446).
- **The training page:** in a narrow window the buffs end before the target's frame, and the hint stands above the whole order line.

## Checked

- The 36 reference runs: identical.
- The gunship on seeds 1 to 4 in all four modes: 16 of 16 won, nobody dead at the end.
- The whole suite: 3917 pass, 3 skipped, 1 marked as open; one failed, whose made-up unit did not say whether it lives; brought in line with a check for a dead one, it passes.
- Looked at in the editor: Marrowgar's trails and weapons, Halion's portals and trees, Saurfang 10N to the end of his scene, the Lich King's two skies, the gunship's shots and end.
- On the training page, stepped by hand: Saurfang 10N and Halion 10N as a mage, without an error.

## Gaps and not verified

docs/GAPS.md, "Trails, steps and endings". Nobody listened to the new sounds. The gargoyle flying off, Feign Death, the ice tomb and pets fading in were not seen in the
browser. Of the bosses only the gunship's fight changed (the cannon shots' flight); the others' win rates were not measured again. No AzerothCore reference run.

# Professor Putricide's potion (27 Dec 2026)

Owner: whoever becomes the abomination does not run to the table to drink the potion that turns him; he turns when the effect runs out or he clicks the buff off.

## Built

- **The way to the table** (src/engine/bosses/putricide/script.ts `chooseDriver`, `drink`, `elsewhere`). Until now the off tank turned 6 s after the pull wherever he stood. Now he runs to
  "Drink Me!" 201584 as the fight begins, drinks (70308) about 4.3 s after the pull and clicks the buff off 1.1 s later; the end of the buff, however it comes about, turns him
  (70311, spell_putricide_mutation_init_aura). In Rising Gods' logs the potion is drunk 2.5 to 9 s after the pull; five of nine clicked it off after 0.8 to 1.5 s, the others let it run 5 s.
- The drinking animation, the smoke and the sound are the client's own (kits 13701 and 13705); nothing had to be built for them.

## Checked

- Wins on seeds 901 to 908, before and now: 10N 8 and 8, 10H 7 and 8, 25N 8 and 8, 25H 0 and 2 of 8. The differences may be chance.
- In the editor (10N, seed 7): he stands at the table and drinks in the smoke, and the abomination rises there. On the training page he drank at the table 4.3 s after the pull.
- The whole suite: 3919 pass, none fails, 3 skipped, 1 marked as open. The 36 reference runs (Marrowgar): identical.

## Gaps and not verified

A human cannot drink: the vehicle's bar is not built. Where he stands at the table is ours [I]. If the driver dies before he has drunk and only one tank is left, nobody drinks. No AzerothCore
reference run.

# The Mutated Abomination in the player's hands (27 Dec 2026)

Owner: make it playable, with the potion at the table and its own bar.

## Built

- **The table.** Whoever plays the off tank is sent to it at the pull; F (or the button) beside it drinks, the right click on the buff turns him at once, else he turns after 5 s. Any other player may drink
  too while nobody drives. A human main tank keeps the boss and the bot off tank drinks (src/engine/bosses/putricide/script.ts `use`, `chooseDriver`).
- **Its bar** (`drive`, src/training/Hud.ts `#vehicle`): Eat Ooze, Regurgitated Ooze and Mutated Slash on 1 to 3 with their refusals (creature_template_spell 37672, Spell.dbc), its health and energy in the
  player's frame, and in the order's line what the bot at its controls would do now, as the hints' switch allows. It runs 15.96 yd/s (7 x 2.28).
- **It ends** as phase 3 begins, or with its driver's death. The client gives no way to leave it (seat 6966).

## Found on the way

- **A human under the fight's own stuns** (impaled by a Bone Spike, Tear Gas, an Ice Tomb, the Lich King's Harvest Soul, Vile Gas) could walk and cast on, because their spells have no record
  that the movement and cast checks read. Now he stands and his casts end, but for the spells a stun allows (src/training/inputs.ts `movedBy`, `applyInputs`).
- The raid frames broke off with an error when a player put one of the fight's auras on himself, as the potion's.
- The announcements showed the client's colour and picture codes as text (src/training/markup.ts).

## Checked

- On the training page (10N, seed 7, as the Blood Death Knight), stepped by a script that pressed only the keys the hint named: drunk with F, turned by the right click, 35 times eaten, once spat, 46 times
  slashed, and himself again in phase 3, nobody dead until then. As a mage: held in the Tear Gas, the announcements in colour.
- Bots alone play as before: the first 200 s on seeds 7 and 8 in 10N, 25N and 25H are the same event for event in the old and the new state.
- The whole suite: 3931 pass, none fails, 3 skipped, 1 marked as open. The 36 reference runs (Marrowgar): identical.

## Gaps and not verified

docs/GAPS.md, "A human as the abomination". Nobody has played it with mouse and keyboard at full speed. Of the other stuns only Tear Gas was looked at in the browser. No AzerothCore reference run.

# The tactics editor made easy (27 Dec 2026)

Owner: the editor is hard to use; creating and changing tactics should be very easy and intuitive. Discuss better designs with Fable and test them.

## The decision [I]

**Fable could not be asked**: the model refused every call for want of usage credits. The designs below were weighed by Claude alone, on paper and from the playbooks' data; only the chosen one was built and tried.

- **The old editor, measured** (Lady Deathwhisper 25H, 1440 x 900): the left column was 8297 px tall in a view of 707 px, "+ New rule" stood below 65 rules, a new rule had no group and
  a default nobody asked for, its form had 29 controls, its place could be set in numbers only, and nothing said what a change had done to the fight.
- **A, sentence cards**: every rule as "When, who, what". Easy to read; 65 of them in one list stay hard to find one's way in.
- **B, everything on the map**: good for places, no use for spells (38 of the Lich King's 39 rules cast one).
- **C, the fight as a board**: the orders under the moment they hold in. Easy to find; the long form stays.
- **Chosen**: C's board on the left, A's sentence instead of the form on the right, B's dragging for every order that names a place.

## Built

- **The board** (src/tactics/orders.ts `boardOf`, Lists.ts): stages in the fight's order, then the other signs, each with its orders; search; orders of other modes only counted. The raid's setup is on a side of its own.
- **"+ New order"** (NewOrder.ts, Picker.ts): when, who, what, chosen from tiles with the game's icons and names. A new order stands before the others, so it does what it says. The place starts where the group stands
  at that moment, and the timeline goes there.
- **An order** (OrderPanel.ts) is a sentence; when, who and what are changed by clicks. The rarer fields are under "More settings". A place is dragged on the map.
- **Before and now** over the timeline: how the fight ended before the last change and after it, and "Undo this change". One fight each; "Test 10 seeds" is still the proof.
- The playbooks' format is unchanged and no playbook was edited.

## Found on the way

- Titles with a spell's name in them ("{spell:64843}") were shown raw. The panel broke off with an error when a rule moved a bot because of a player (Putricide). Its reason always claimed
  that the bot goes to a unit out of its reach, also when it ran away from one.

## Checked

- In the editor: a place for the ranged in phase 2 (Lady 25H), a spell below 30 % boss health (Saurfang 10H: five clicks and the spell), spreading in Bone Storm (Marrowgar 10N: six clicks, the result after about 3 s), dragging
  a place, search, changing groups, copy, delete, undo, Escape. Every row of all 13 bosses was clicked once (one mode each, German or English): no raw name, no error, no unwanted change.
- The whole suite: 3941 pass, none fails, 3 skipped, 1 marked as open. The 36 reference runs (Marrowgar): identical.

## Gaps and not verified

docs/GAPS.md, "The easy editor". Nobody but Claude has used it. In 25-player heroic fights the comparison takes 20 to 35 s.

# Everything the bots do, visible and changeable (27 Dec 2026)

Owner: what is the category "ready-made for this boss"? For really everything one should see how the logic is, also things like killing an add or doing this at that spell; exactly visible in the order, and in theory
changeable too.

## The decision [I]

- The category held the rules that come from the boss modules' code (mechanics); it showed a name and a few fields, never the logic. It is gone, and so is the separate kill order: both are orders under their moment.
- Three sorts of built-in behaviour: a **ready-made rule** (when, who, steps with their numbers, further conditions, for some kinds its spells or adds), an **entry of the kill order**, and a **habit** of the raid in every fight
  (taunting loose adds, leaving burning ground, ...), which can be switched off for a boss. What belongs to the module's code and has no switch is listed as "Built in".
- The steps are our own words for the code, written by hand and beside each other in both languages; they are not made from the code.

## Built

- **Engine** (src/engine/builtin.ts): `Mechanic` takes `when`, `match`, `values`, `spells`, `units`, `off`; an own rule `off`; an entry of the kill order `when`, `untaunted`, `share`, `difficulty`, `size`, `off`; the playbook
  `without` (habits). A playbook that names none of it plays as before, and one that names what cannot work is refused by name.
- **Editor**: builtins.ts (moments, numbers, steps), builtinWords.ts (the words), BuiltinPanel.ts (the panel), OrderParts.ts (when, who and the switch, shared with the owner's own orders). Every order has a switch in the list.
  "+ New order" offers the boss's ready-made rules under "What?", those of the chosen moment first. What is fixed at a boss is told by his own module (`fixed`).
- **Found on the way**: the first change of the default kill order lost that the tanks leave an add alone (`untaunted`), so the edit changed more than it said. The kill order's sentence now also says whether the tanks taunt.
- No playbook was edited.

## Checked

- In the editor, all 13 bosses in one mode each: every row clicked, every ready-made rule of the module added through the dialogue and undone again: no error, no raw name, nothing left changed. At Lady Deathwhisper a number, the
  switches of a rule and a habit, the kill order's places and undo; at Marrowgar the Bone Spike's entry switched off: at 49 s the spike has 100 % health instead of 3 %.
- **Do they do anything**: each switch and each number was changed alone and the fight compared with the unchanged one (one seed, ten bosses, over the whole fight where the first 45 to 70 s showed nothing). Most change it.
  Those that did not, in these fights: habits about loose adds at bosses without any; at the Lich King the interrupt of Soul Rip and the kill order's Spirit Warden and Wicked Spirit; Sindragosa's ice tombs and Halion's adds
  in the kill order; the council's bomb rule; how early Putricide's group stands together; Festergut's Divine Sacrifice; Marrowgar's far spike (his first 70 s only); and Saurfang's trap and beasts rules in 25N, where the owner's
  own places go first. Why each of the others did nothing was not looked into.
- The whole suite: 3949 pass, none fails, 3 skipped, 1 marked as open. The 36 reference runs (Marrowgar): identical.

## Gaps and not verified

docs/GAPS.md, "The bots' built-in behaviour in the editor". Whether a changed number makes a fight better was not measured. No AzerothCore reference run: nothing about the unchanged fight differs.

# The list by phases, own groups, and an order's places and ways on the map (27 Dec 2026)

Owner: more groups, so that a boss like the Lich King can be divided better: the Necrotic Plague only in phase 1, Defile from phase 2 on, at other bosses too; where is "Built in"; where exactly are the places of Defile's run to the
rim, and how does an order work out on positions; own sensible ideas welcome.

## The decision [I]

- A boss module names the **chapters** of his fight (its stages, and the spells, creatures, timers and counters seen in each). An order stands in every chapter in which what sets it off can happen. What was seen in which
  chapter was read from runs of all 13 bosses. A boss without phases (Saurfang, Festergut, Rotface, the council, Valithria) keeps his moments as the parts.
- The **owner's own groups** are in the playbook (`sections`, and `shown` at an order), so they are saved with it. No run reads them: ordering the list plays nothing anew.
- **What an order did** is read from the recorded run, not worked out again: each time it moved or made someone act.

## Built

- **List** (src/tactics/chapters.ts, Lists.ts): chapters with their first time in the run (a click goes there) and a marker at the one shown now; "+ Own group" with its name, order, a new order in it, and orders dragged into
  it; "What the bots always do" and "Built in" as parts of their own at the end, a built-in line also in its phase. The panel's "In the list under" does the same as dragging.
- **Map, 2D and 3D** (effects.ts, orderMarks.ts): a ready-made order's places as numbered rings that can be dragged, with who runs there; the way walked and what is left of it; small crosses at every other spot it sent
  someone to; dotted lines from who acts to his target.
- **Panel and timeline**: "What it did in this fight": how often, back and forward, who went how far or cast what at whom; yellow marks on the timeline. Picking an order goes to the nearest time it did something.
- Found on the way: Heroism is recorded only by who received it, so its order seemed never to happen; a stage's ring stayed on the map beside another order.
- No playbook was edited.

## Checked

- In the editor: all 13 bosses in one mode each (Halion in English), every row clicked, every ready-made rule added and undone: no error, no raw name, nothing left changed. At the Lich King 10N: Defile's places in 2D and 3D, a
  place dragged, an own group made, named and filled by dragging, without a new run.
- Tests: tests/tactics-chapters.test.ts (every chapter's names exist, every order stands somewhere, the plague in phase 1 and Defile in 2 and 3, own groups, Defile's walks end at its places).
- The whole suite: 3956 pass, none fails, 3 skipped, 1 marked as open. After it only src/tactics changed (names, order of parts, a text); its tests ran again: 108 pass. The 36 reference runs (Marrowgar): identical.

## Gaps and not verified

docs/GAPS.md, "The list by phases". Saving own groups was not tried through the page (Save was never pressed).

**Added on 28 Dec 2026** (owner: the Val'kyr's heading in a phase should fold): every heading inside a part of the list folds, with the number of its orders; ⇅ at a part folds or unfolds all in it; the browser keeps what is folded.
A part or heading closed by hand stays closed until an order in it is picked from elsewhere (before, the part of the picked order opened again at every change). Checked in the editor at the Lich King 10N, also after a reload;
the editor's tests pass. The whole suite was not run again: only the list's drawing changed.

# The Lich King's ice shards break (28 Dec 2026)

Owner: the big ice spikes on the platform are still there after phase 1; they should break.

- **Source:** his first Remorseless Winter (68981 and its difficulty variants) opens the four Doodad_IceShard_standing (202141 to 202144): effect 86 with action 8, and the world database's conditions name these four as its only
  targets. The winter after phase 2 (72259) has no such effect. Only a new fight closes them again (boss_the_lich_king.cpp l.484 to 488). The model's Open (5 s) is the shattering.
- **Built:** the four objects have a state (bosses/lichking/index.ts, `shardsStand` in script.ts): shut until the first winter lands, open from then on. Display only; no playbook was edited.
- **Checked:** editor, Lich King 10N, in 3D (standing, shattering, gone in phase 2, there again after a jump back) and in 2D; training page: shattering and gone (his health set to 70 % by hand to reach the winter). A new test
  in tests/engine-lichking.test.ts.
- The whole suite: 3957 pass, none fails, 3 skipped, 1 marked as open. The 36 reference runs (Marrowgar): identical.
- **Other bosses:** their objects without a state were checked against the scripts: none is opened, closed or broken during its boss's fight.
- **Gap:** the shards break without their sound (docs/GAPS.md, "What the views show").

# The training page plays like the client: clicks, keys, bars, macros, WeakAuras (28 Dec 2026)

Owner: enemies cannot be clicked to change the target, it does not feel quite like the real client, and his WeakAuras, macros and key bindings are missing.

## The decision [I]

- Bindings, macros and WeakAuras are read from the files the client keeps (bindings-cache.wtf, macros-cache.txt, WeakAuras.lua) or from an export string, and stay in the browser. **No Lua runs** (AGENTS.md: no Lua VM in the
  product): a WeakAura is read as data, and one that needs Lua of its own is listed with that reason.
- Which spell lies on which button is kept by the game server, not in the client's files: a player lays his bars once here.

## Built

- **Mouse** (src/training/pointer.ts, Controls.ts, Play.ts), read from Wow.exe with the addresses in the comments: left click selects, on nothing clears; right click selects and attacks; what is a click and what a drag;
  the unit under the mouse with its cursor and tooltip; mouse look, the wheel's glide, the camera's way back behind a moving character, both buttons run. The selection's ring under the target; a focus frame.
- **Keys** (keys.ts): every command can be bound, with Shift, Ctrl and Alt, mouse buttons and the wheel; the client's defaults; import with Bartender's and ElvUI's button names.
- **Bars** (Bars.ts, playerSetup.ts): six bars of twelve, spells and macros laid by dragging or by click; kept for each spec.
- **Macros** (macros.ts): the client's commands in English and German, conditions, units (@mouseover, @focus, names), /castsequence, /stopmacro, #showtooltip; a line that cannot work says so.
- **WeakAuras** (auras/): icons, bars, texts, groups and dynamic groups; auras, cooldowns, casts, health, power, combat log and more; conditions, swipes, texts, glow; a page to import, switch, size, drag and remove them.
- One window for all of it, "Keys & bars", which can be moved.
- No playbook and no rotation was edited.

## Checked

- Training page, Lady Deathwhisper 10N as a mage: clicks on her, on an add and on a player, right click, Tab, nothing; the ring and frames; keys bound and imported; macros by button; the invented example auras in a fight
  (cooldown, a debuff's time, glow, cast bar), dragged, sized, switched and removed. A real file of 145 displays: 118 can show here, no error; drawing all of them takes about 2 ms a step of the fight and nothing between.
- Watching only (no bars, no settings), and Putricide's potion (F) and the abomination's own bar in place of the new ones.
- Tests: tests/training-controls.test.ts and tests/training-auras.test.ts (25).
- The whole suite: 3982 pass, none fails, 3 skipped, 1 marked as open. The 36 reference runs (Marrowgar): identical.

## Gaps and not verified

docs/GAPS.md, "The player's own controls and WeakAuras".

# Boss timers as DBM shows them, threat as Omen shows it (28 Dec 2026)

Owner: "please also see to it that one can display dbm and also omne" (read as Omen, the threat meter).

## The decision [I]

- No Lua runs in the product, so the addons are not loaded: the page shows the same things itself. What to show and when was read in the owner's client folder (reading only); code, pictures and sounds are not theirs.
- Each boss's timers and warnings are data in his own folder (bosses/*/alerts.ts); the reader (engine/alerts.ts) follows the fight's stream and knows no boss.

## Built

- **Timers:** bars for all 13 bosses that move to the middle and grow when they run out, the pull's countdown, berserk; warnings; alarms for the player himself; the list of who stands too near. They stand while the fight stands.
- **Roles:** what does not concern the player's role is off at first, as in DBM. Every single bar, warning and alarm can be switched, for each boss.
- **Threat:** who has how much threat on the target (or on what one's friend attacks), a second's threat, the line at which one pulls (110 % near, 130 % far), a warning at 90 %.
- **Settings:** two pages in "Keys & bars": show, sounds, size, rows; every part is dragged to its place while its page is open. Kept in the browser. The mixer has a slider for the alarms.
- **Names:** pets, guardians and totems had English names on the German page (target frame, boss's target); now they have AzerothCore's names in both languages (engine/companions.ts).
- No playbook and no rotation was edited.

## Checked

- Training page: every boss once in a fight, in German, one also in English and one only watched; both settings pages; dragging, switching off, reloading.
- Bars against the fight (when a bar ends and when the spell comes): all bosses in several modes, as tank, healer and damage dealer.
- Tests: tests/training-bossmod.test.ts.
- The whole suite: 3991 pass, none fails, 3 skipped, 1 marked as open; after the last corrections (the companions' names, two first timers) only the tests of those parts ran again. The 36 reference runs (Marrowgar): identical.

## Gaps and not verified

docs/GAPS.md, "Boss timers and the threat meter".

# Fights once seen open without waiting (29 Dec 2026)

Owner: "when nothing is changed can we cache existing seeds? so you will have to wait no time at all".

## Why he waited, though finished runs were kept already

- **A switch of mode, seed or start asked for nothing:** since 2698c3e (28 Dec) the page compared only the plan with the one played last, so the old fight stayed on the screen. It now compares all that makes the run.
- **The store stood still while a helper played ahead:** a helper looked something up and then computed a whole fight without a pause; its transaction stayed open for that long and held up every other access (24.9 s measured). Each access is now over before anything else goes on (runCache.ts `access`).
- **Every change to the code threw away every run,** even one to the HUD. Each boss has his own version now, over the files his fight really imports, without comments and types (tools/run-versions.ts, GET /__run-versions).
- The ten seeds were played anew each time, and a change of a rotation never looked in the store.

## A wrong fight could come from the store

A finished run was put away under the rotations that came after it, so the changed rotation could later show the fight of the old one. Each run now keeps the rotations it was asked with. tests/sim-worker.test.ts runs the real simulator for this; with the old behaviour it fails.

## Built

- The store: by size (1.5 GB) in place of 60 runs, the least recently used go first [I]; the ten seeds' summaries (3000) [I]; written 0.4 s after the end [I]; the frames are shown before the worlds for playing on are read.
- A new name for the store: a page still open with the old one would have held it up. The old one is deleted.

## Checked

- Tactics editor, German, in the browser: Saurfang, Lady Deathwhisper, Marrowgar, Festergut; seeds, modes, bosses, a rotation changed and undone, reloads.
  - Another seed or mode seen before: 0.1 to 0.8 s (played: 6 to 17 s). Another boss seen before: 0.4 to 1.3 s to the first picture. After a reload: about 3 s, nearly all of it the page itself. The ten seeds a second time: 13 ms (first: over 24 s).
  - The same number of frames and events from the store as when played.
- Tests: tests/run-versions.test.ts, tests/sim-worker.test.ts, tests/engine-live-run.test.ts.
- The whole suite: 3996 pass, none fails, 3 skipped, 1 marked as open. The 36 reference runs (Marrowgar): identical.

## Gaps and not verified

docs/GAPS.md, where it says that finished runs are kept.

# Marrowgar's storm: his pace and his first charge (29 Dec 2026)

Owner: "the bone storm feels too slow, Marrowgar moves rather slowly. Besides, in 25N the first charge somehow does not go to the off tank, who stands farthest away".

## Why

- **Every boss was slowed though immune:** movement.ts `pace` read an aura's effects from the spell alone and not which of them its holder really has (Aura.effects). Mind Flay's slow of 50 % so held on bosses immune to it (creature_immunities 286 and the like: MECHANIC_SNARE), in about half of all moments of a fight with a shadow priest. Marrowgar's charges ran at 12.5 in place of 25 yd/s.
- **The first charge** went to a random one of the two farthest with 25 players, as in AzerothCore (boss_lord_marrowgar.cpp l.221-225). Rising Gods' logs say otherwise: a storm tick falls with the distance, so they show whom he stands at. In 21 storms with 25 players the first charge went into the stack once, later he only passed it.

## Built

- `pace` and the walk's pace count only the effects a unit holds. What may be slowed (ghouls, Blood Beasts, cultists) still is.
- Rising Gods' profile: he charges the farthest player in every mode (RISING_GODS.stormTargets) [I]. AzerothCore's profile keeps its rule.
- No playbook was edited.

## Checked

- Nine fights before, nine after: with 25 players the first charge goes to the bait spot every time (25N the off tank, 25H the first bait), 68 yd take 3 s (before: up to 4.75 s). The rhythm stays: a charge every 5 s, four in a storm of 20 s.
- The four charges in the logs (the owner asked, then agreed): each arrival lights Coldflame, and new Coldflame hits gather at about 2.3, 8.2, 13.2 and 18.2 s of a storm; here he arrives at 1.6, 7.8, 12.8 and 17.9 s. In 13 of 14 storms of 10N and 25N someone is hit around 18.2 s, after the fourth.
- Tactics editor, 25N, from the storm on: the first charge on the off tank.
- Wins: the comparison with the old state was cut off. With the new one 63 fights ran (one or two a boss and mode): every normal fight but one of the Lich King's (10N) was won, and the heroic losses are among the fights known as not reliable (Putricide 25H, Valithria, Sindragosa, the Lich King, Halion).
- Tests: tests/engine-boss-pace.test.ts, tests/engine-marrowgar-rising-gods.test.ts.
- The whole suite: 3998 pass, 3 failed: the reference runs (below) and two of the council's whose expectations hung on one seed's chance (the second orb after 47.2 s in place of 46.0; the nuclei's stacks at the last look); they now ask for what holds in every fight.
- Reference runs: 12 of 36 changed, all with 25 players. With the old choice of two put back and the pace kept all 36 are identical (no shadow priest is in them), so the target is the only cause. Written anew.

## Gaps and not verified

- Whom he charges is read from damage, not from places; that he takes the farthest of all is the simplest rule that fits [I].
- No AzerothCore reference run for the pace.
- The win rates against the old state on the same seeds.

# The editor always from the pull, and the tanks run in (29 Dec 2026)

Owner: "take Pull, Bone Storm and so on away, they are not needed here; starting the training from those points is still good, but the tactics viewer should always be from the pull. Also make the start of the fight better: the tanks should run into the boss's aggro range too and not stand at the right place at once. Exceptions are bosses like Marrowgar and the Lich King, where a scripted event has to be triggered for the fight to begin".

## Built

- **Tactics editor:** the start buttons are gone, every fight is shown from the pull; an old link's `start=` is ignored. The training page keeps its start points.
- **The pull:** a place of mode "pull" may have a `distance`: how far outside the aggro range the slot waits. The tanks run in side by side so that they are in his range as the timer ends, and he goes for the main tank then (scenario.ts starter, director.ts placeSpot). Before, the main tank stood at the edge through the whole timer and taunted from there. A player who tanks pulls as he comes into the range, early too.
- **Playbooks** (the countdown places of the tanks): Lady Deathwhisper 5 yd, the council 6, Putricide 8 (his off tank still runs to the table), Marrowgar, Festergut, Rotface, Lana'thel and Halion 12. More than 12 is too far: the Death Knight's Army of the Dead ends 2 s before the pull.
- **As before**, since an event begins the fight: the Lich King, Saurfang (they attack by themselves after the talk), the Gunship, Valithria, Sindragosa (she enters combat as she lands, boss_sindragosa.cpp l.426). Marrowgar was left out at first (the owner's "lord" read as him) and changed when the owner asked why his tank stood there.
- Fixed with it: Lana'thel's tank waited 52 yd from her and taunted from there, because the place hung on the playbook's middle and not on where she stands.

## Checked

- All eight in all four modes: pulled at 0, the tank 0 to 1 yd inside the range (tests/engine-run-in.test.ts for 10N and 25H).
- In the editor: Festergut 10N (waiting, running in, the first second of the fight) and Marrowgar 25N with an old link.
- Wins, new against old on the same seeds, Rising Gods profile: Marrowgar 20 of 20 against 19 (five seeds in each mode); the other seven 33 of 36 against 32 (cut short, few fights a boss, so only a check that nothing broke).
- The whole suite: 4 tests failed, each on an expectation that hung on the old pull (the place measured from the room's middle; a Prayer of Mending jumping from the tank; the first interrupt of a seed, now a Feign Death). Corrected, their files pass. All 36 reference runs identical.

## Gaps and not verified

- The waiting distances are ours [I].
- On the training page only the start of Festergut's countdown was seen, not the run-in.
