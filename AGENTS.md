# wotlk-web

A browser training product for World of Warcraft 3.3.5a raid bosses, ICC and Ruby Sanctum, in
TypeScript. It runs on our own lean engine in the browser, with bots that follow the owner's
tactics. The owner's friends will use it, up to ten at once, from a very small server.

**Direction (owner, 20 Nov 2026).** The 1:1 browser client and the AzerothCore training server are
saved as tag `full-client-2026-11-20` and branch `full-client`. The design and all decisions are in
[docs/TRAINING-DESIGN.md](docs/TRAINING-DESIGN.md) (§8 lists them). The engine spike is running
(decision 13). Until it ends, the AzerothCore server and the FrameXML client below stay as the
reference; the sections on them describe that reference, not the product.

## Owner decisions

Settled; do not reopen them unless the owner asks.

- **Browser only, our own HUD.** No FrameXML, Lua VM or glue in the product; login is a training
  start page. The HUD can look like default WoW or ElvUI-like, with movable frames.
- **Our own engine.** It is pure TypeScript with serialisable state, a seeded random source and
  fixed steps. Between engine and client runs our own typed stream of snapshots and events, not the
  3.3.5 protocol. The stream is also the run log, the replay and the rewind.
- **Bots follow the owner's playbooks through one director.** Tactics are data, not code: stages,
  mechanic rules and steps (see the design).
- **First characters:** Blood Death Knight, Fire Mage, Restoration Druid (Tree of Life).
- **Controls are visual, never chat-only.**
- **Multiplayer comes after the Marrowgar product;** the raid leader owns time controls.
- **Assets are served pre-packed from our server,** per boss and lazily. This is a shielded fan
  project, the owner's call.
- **enGB and deDE only.** An unset or unknown locale is an error, never a fallback. A language
  switch rebuilds everything.
- **Game text comes from game data:** DBC names and tooltips, GlobalStrings.lua read as data, boss
  yells from AzerothCore's locale tables. HUD and tool labels are our own, in both enGB and deDE.
- Code from the old project (`F:\wotlk-browser-clean`) enters only after review and is recorded in
  `docs/PORTING.md`. WoWee-derived code is allowed.

## Where behaviour comes from

- **What the client does itself comes from Wow.exe by reverse engineering**, with the addresses
  cited (tools below): rendering, animation, the camera, the player's movement physics, tab
  targeting, the spell queue.
- **What the server decides comes from AzerothCore's source**, cited by file and line: spells,
  auras, boss scripts, threat, ranges, timers. The source is in `.pb-build/`.
- **Rising Gods combat logs override timers and damage** per server profile once the owner records
  them. Positions and ranges never come from logs.
- No test sessions in the native client.

## Working rules

- Fix causes at their source. Don't patch symptoms.
- Say something is done only after checking it in the running browser and, for game rules,
  against AzerothCore reference runs, plus tests. Name what was not verified.
- Put decisions to the owner one at a time, with a recommendation.
- Commit or push only when the owner asks. Comments and docs are in English.

## The reference: the FrameXML client against AzerothCore

This is the saved 1:1 client and the AzerothCore training server, kept running as the reference
until the spike ends. The product's own tools replace these as they arrive.


Drive the page from the terminal instead of screenshots and pixel coordinates. Start the preview
servers `gateway` (runs with `--test-login --agent`) and `web`, open
`http://localhost:5174/?locale=deDE&autologin`, then use `node tools/agent.ts <command>`; every
answer is JSON (the commands are listed at the top of [tools/agent.ts](tools/agent.ts)):

- `state`: screen, player, zone, cast, focus, open windows, log positions.
- `lua "<code>"`: values and prints from the interface's Lua, e.g. `lua "GetContainerItemCooldown(0, 1)"`.
- `frames <match>`, `texts`: what is shown, with names, rectangles and plain text.
- `click "Welt betreten"` or `click CharSelectEnterWorldButton`, `hover`, `key B`, `type "text"`: through
  the real input path; a click on a covered frame is refused and names what covers it.
- `wait "<lua condition>"`, `wait --event PLAYER_ENTERING_WORLD`.
- `errors`, `events`, `packets --match SPELL`: Lua errors, packet handler errors, events and packets
  (hex) since a position.
- `screenshot file.png --frame ContainerFrame1 --scale 2`: only when the look matters.
- `gaps`: the engine functions and methods the loaded interface calls that are still missing, by
  number of call sites (a static scan; load-on-demand parts count too).

`node tools/m2-info.ts "Spells\Ghost_State.m2"` prints what an M2 holds through the gateway
(sequences, bones, batches, colour/transparency/texture animations, particle emitters, attachments).

- `enter-world`: from login (with `?autologin`) or character select into the world.
- A second client: `?locale=deDE&autologin=2` logs in the second test account (Webzwei) on another
  tab; send it commands with `node tools/agent.ts --page 2 …`. Put a tab in front while it logs in
  (a background tab is throttled). Webtest and Webzwei are level 10, enough for a raid.
- Instances: the test account has GM level 3. Type `.gm on`, then `.tele <name>` in chat (names in
  `acore_world.game_tele`, e.g. `Deadmines`, `NaxxramasInstance`, `BossPatchwerk`). Through the Bash
  tool set `MSYS_NO_PATHCONV=1`, or Git Bash turns a leading `/` in typed text into a path.
- `locale enGB`: the language switch, as the page's buttons do it.
- `perf`: the measured login screen and world interface times, long tasks and frame times.

Boss tactics are the owner's playbooks, `server/playbooks/<boss>.json`, made with the tactics editor
(training panel, "Edit tactics"). The bots follow them (mod-playerbots' "wotlk training" strategy in
server/patches/mod-playerbots-training.patch; the module's PlanFor). Change a boss's play in its
playbook, not in bot code. During a run only the plan moves a bot: `MovementAction::IsMovingAllowed`
refuses every mod-playerbots movement action except the playbook's `allow` list (default `avoid aoe`);
attack actions still pick targets and mark, but cannot walk. Patch the playerbots checkout in
`.pb-build/modules/mod-playerbots`, then regenerate the patch there with `git add -N src/Ai/Training` and
`git diff`. Run `server/build.sh` without `MSYS_NO_PATHCONV` (its `git -C /f/...` needs the path
conversion).

Boss training: the world server logs every second of a run (`mgt-tick`) and what is not as intended
(`mgt-anomaly`: a bot away from the stack, a tank off its spot, the boss out of the middle, Coldflame
in the stack, a hunter off its side, deaths). Run `node tools/training-monitor.ts` in the background
while a run plays (a summary per run when it stops), or `--since 10m` afterwards. Check it after
every change to the training or the bots' strategy (server/patches).

`node tools/check-text.ts` walks login, character select and the world's main windows and fails on
any text of the other locale (the acceptance check, SPEC-M1 §7); texts that match no client string
are listed for review (they should be server or DBC text).

In the page's console the same is `wotlk.agent.run("lua", { code: "…" })`. Development builds only.

## Reverse-engineering tools (client-side behaviour)

What the client's XML/Lua does not define (sizes, constants, call semantics) is the engine's. It is
taken from the binary by reverse engineering only; no test sessions in the native client (the owner's
decision, 19 Nov 2026: they take too long):
- `tools/re/decompile.sh 524fc0 callers:77f0b0` prints Ghidra's decompiled C (about 20 s a call;
  the analysed project is `C:\Users\Robin\tools\ghidra-projects\wow335`, Ghidra 11.0.1 beside it).
- `python -I tools/re/luafn.py UnitLevel` finds the C function behind a Lua global or method;
  `strref.py ELITE` the code using a string; `strings.py 5978e0` the strings a function uses.
- `python -I tools/re/dis.py 524fc0 [--all]` disassembles (with the float constants it reads),
  `xref.py calls 77f0b0` lists callers and tail jumps (capstone and pefile from pip).
- `python -I tools/re/handlers.py GROUP` lists the packet handlers by opcode; `events.py 0xb5` (or a
  name) the event numbers the code passes to FrameScript_SignalEvent.
- `src/generated/` is git-ignored and made by tools: `node tools/generate-protocol.ts` (opcodes and
  enums from AzerothCore), `python -I tools/re/messages.py` (the client's game message table,
  from Wow.exe) and `node tools/character-data.ts` (the character sheets' data: class and race stats,
  items, gems, enchants, talents, GT tables and passive spells, from acore_world and the client's
  DBCs) and `node tools/item-levels.ts` (the premades' item level and quality from AzerothCore's world dump in
  `.pb-build`, for mod-playerbots' gear score). Run all four after a fresh checkout.
- `node tools/api-ledger.ts` rewrites `docs/RE-LEDGER.md`: every Lua function and widget method of
  the client (`tools/re/wow-api.json`) as traced, built, stub, missing. Run it once on the login
  screen and once in the world after changing the API. "Traced" needs the Lua function's own
  address in a comment of src/.

The API ledger and `gaps` belonged to the FrameXML client and are retired with it (decision 10).
For client-side behaviour: find the function, decompile it, build it with the addresses cited,
test, and check in the browser.

Cite the addresses in the comment. These sources often name the function or the value first:

- [samwhosung/benilla](https://github.com/samwhosung/benilla) (Rust, 1.12.1): values traced from the
  1.12 `WoW.exe`, with addresses and float bits in the comments. Its tooltip constants (wrap 230.4,
  pad 10.24, column gap 38.4) matched the 3.3.5a client exactly. The most reliable of the three.
- [Onixaz/benilla-wotlk](https://github.com/Onixaz/benilla-wotlk) (Rust, 3.3.5a) and
  [Kelsidavis/WoWee](https://github.com/Kelsidavis/WoWee) (C++, 3.3.5a): useful for structure and
  API coverage, but some values are guesses (tooltip wrap 260, and 180–320) that the native client
  contradicts.

A 1.12 value can differ in 3.3.5a, and a reimplementation can be wrong: confirm what you take in the
3.3.5a binary and cite both the source and the address in the comment. `docs/RE-LEDGER.md` lists
every Lua function and method the client registers and how far ours follows it.

## Environment (verified 18 Nov 2026)

| What | Value |
| --- | --- |
| Client | `F:\Wow\wow_second`, `Data\enGB` and `Data\deDE` MPQ chains |
| AzerothCore | Containers `wotlk-browser-ac-authserver` (host `127.0.0.1:3725`), `wotlk-browser-ac-worldserver` (`127.0.0.1:8086`), `wotlk-browser-ac-database` (`127.0.0.1:13307`) |
| Do not modify | `F:\wotlk-browser` (old, dirty copy) |
