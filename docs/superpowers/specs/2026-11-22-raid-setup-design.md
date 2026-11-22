# The raid's setup per boss (design)

Owner, 22 Nov 2026: "es wäre schon gut, wenn man das Setup im Allgemeinen pro Boss anpassen könnte";
chose the free setup ("A: freie Aufstellung") and approved the design ("Ja, so bauen").

## Data

- `Playbook.raid?: RaidMember[]` with `{ name, cls, role }` (`src/engine/raid.ts`). Absent: the ten of
  today (`DEFAULT_RAID`, the former `ROSTER`), so Marrowgar's reference runs stay identical.
- `raidOf(book)` checks it and throws on an error (never a stand-in): 1–10 members, at least one
  tank, names unique and not empty, only WotLK's class-role pairs (`CLASS_ROLES`; the hunter role is
  the hunter class's alone). Health by role stays the [I] model (tank 60 000, others 30 000).

## Bots by class

- Spells by class are already tables (taunts, interrupts, crowd control, the hunter's trap).
- Defensives gain the warrior (Last Stand 12975 → 12976, +30 % maximum health 20 s, 3 min,
  spell_warrior.cpp l.233–251; Shield Wall 871, −60 % 12 s, 5 min) and the druid (Barkskin 22812,
  −20 % 12 s, 1 min; Survival Instincts 61336 → 50322, +30 % maximum health 20 s, 3 min,
  spell_druid.cpp l.1047–1090), from Spell.dbc. The table carries each one's effects (damage taken,
  maximum health, healing taken); combat reads them from it.

## Gear and looks

- Gear by class and role (`gearFor(cls, role)`): each spec's T10 set at item level 251, matched to the
  spec by its ItemSet.dbc bonus spell (e.g. set 885 "Priest T10 Healer", 886 "Priest T10 Shadow"; the
  former holy priest wore 886, now fixed), with the armour class's belt, boots and bracers, the cloak
  and weapons.
- Looks by name: the ten keep theirs; another name gets a look derived from the name, of a race its
  class may have (Alliance: Human, Dwarf, Night Elf, Gnome, Draenei).

## Editor

- A section "Aufstellung" / "Raid setup" in the left column: one row per member (class icon, name,
  role); a click opens it in the inspector (name, class from ChrClasses.dbc, role, remove); "add a
  player" below. Every change re-runs the preview. A group that holds no one is marked.

## Not in this step

25-player raids.
