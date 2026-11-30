# Raid Guide: ICC raid training in the browser

A browser trainer for World of Warcraft 3.3.5a (Wrath of the Lich King) raid bosses in Icecrown Citadel. You join a raid of
bots, play your own character, and the bots fight by the raid leader's own tactics. The tactics are edited in a visual editor
and replayed in a simulator before anyone pulls.

It runs on its own engine, written in TypeScript: deterministic, with fixed steps and a seeded random source. Spell and boss
rules follow AzerothCore's source and are checked packet by packet against a reference server. Client behaviour comes from
reverse engineering the 3.3.5a client.

<p align="center">
  <img src="docs/images/training-watch.png" alt="Lord Marrowgar casting Bone Spike Graveyard; the raid frames, the boss frame and the action bar" width="100%">
</p>

## What you see

**Start a run:** choose a boss (Lord Marrowgar, Lady Deathwhisper, Deathbringer Saurfang, or the training dummy), play or only
watch the bots, pick your character, the difficulty and where the fight starts.

<img src="docs/images/start.png" alt="The start page: boss, mode, character, difficulty and start point" width="100%">

**Play your character:** here a Blood Death Knight tanks Marrowgar. Runes, runic power and cooldowns come from the real
spells, and your place in the playbook is shown under the action bar.

<img src="docs/images/training-dk.png" alt="Playing the Blood Death Knight against Lord Marrowgar, with runes and runic power in the player frame" width="100%">

**Edit the tactics:** the playbook editor holds the stages of the fight, the raid setup, each slot's spot on the map, and the
rules the bots follow. Every change is simulated at once, along the timeline at the bottom.

<img src="docs/images/tactics.png" alt="The tactics editor for Lord Marrowgar: stages, raid setup, the room map and a slot's spot" width="100%">

**The same in 3D:** the room from the client's own map files, with the boss's model and each slot's ring, to check spots
against the pillars and the edge of the platform.

<img src="docs/images/tactics-3d.png" alt="The tactics editor's 3D view of Lord Marrowgar's room" width="100%">

**The meter:** damage, healing and damage taken per player over the simulated fight or up to the timeline's position. Click a
player for the breakdown by spell.

<img src="docs/images/tactics-meter.png" alt="The tactics editor's meter: damage per player over the whole simulated fight" width="100%">

**Check the result:** what the bots did in the simulated run, such as Bone Storm charges, Coldflame hits on the stack, Bone
Spikes killed, deaths and the boss's health left. "Test 10 seeds" runs it ten times.

<img src="docs/images/tactics-results.png" alt="The tactics editor's results: Bone Storm charges, Coldflame hits, Bone Spikes, deaths" width="100%">

## Status

- **Bosses:** Lord Marrowgar, Lady Deathwhisper and Deathbringer Saurfang (10 player normal and heroic), plus the Heroic
  Training Dummy as a lab.
- **Characters on the real spell engine:**
  - Fire Mage: done.
  - Blood Death Knight: done; the bot tank Valdris and your own DK.
  - Restoration Druid (Tree of Life): spells done, parity checks under way; the bot healer and your HUD come next.
- **Next:** raid buffs and boss debuffs; then multiplayer with the raid leader's time controls.

The full design and its decisions are in [docs/TRAINING-DESIGN.md](docs/TRAINING-DESIGN.md). Each stage's spec and plans are
in [docs/superpowers/](docs/superpowers/). The progress log is [docs/NIGHT-REPORT.md](docs/NIGHT-REPORT.md).

## Running it

You need:
- Node 24;
- an installed WoW 3.3.5a client with `Data\enGB` and `Data\deDE`. This repository holds no game files; the gateway reads them
  from your client;
- for the reference checks only, an AzerothCore server (see [AGENTS.md](AGENTS.md)).

```powershell
npm install
copy .env.example .env    # then set CLIENT_DIR and the hosts
npm run gateway           # serves the client's files to the page
npm run dev               # the page, on http://localhost:5174
```

Open `http://localhost:5174/training.html?locale=enGB` (or `deDE`). Run the tests with `npm test`.

## Notes

This is a non-commercial fan project for training with friends. It is not affiliated with or endorsed by Blizzard
Entertainment. World of Warcraft and its assets are trademarks and property of Blizzard Entertainment.
