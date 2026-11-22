# Tank cooldowns and the raid's debuffs (design)

Owner, 22 Nov 2026: "ich würde gerne auch in der Preview die Debuffs, die auf den Charakteren sind,
sehen. Ebenfalls sollten die Tanks CDs ziehen, um dem Schaden vom Boss zu widerstehen. Das wird meist
dann gemacht, wenn der Boss viel Runenmacht hat, weil er dann mehr Schaden macht. Visuell würde ich es
auch gerne sehen, wenn die Tanks CDs ziehen." Approved as presented ("Ja, so bauen"), threshold 70.

## 1. The raid's auras in the preview

- A frame keeps, beside each unit's aura spells, when each runs out (`auraEnds`, ms of the run;
  `null` for one without an end). The frame format changes, so the golden hashes are renewed once,
  after checking that the runs' events and summaries are unchanged.
- The tactics page shows raid frames over the map's top left corner: one per player, the name in the
  class colour, a health bar, and up to four aura icons with the seconds left, for the moment on the
  timeline. A debuff of the boss is outlined red, the raid's own buffs green. The auras shown are the
  boss module's `show.hud` spells and the engine's defensive cooldowns; names and icons come from the
  locale's Spell.dbc (decision 9).

## 2. Tank cooldowns: a playbook rule

- Engine table `src/engine/defensives.ts`, by class, in the order used (values from Spell.dbc):
  - Death Knight: Vampiric Blood 55233 (10 s, 1 min; +15 % maximum health, aura 34; +35 % healing
    taken, aura 118), then Icebound Fortitude 48792 (12 s, 2 min; −30 % damage taken, aura 87).
  - Paladin: Divine Protection 498 (12 s, 3 min; −50 % damage taken, aura 87).
- Their effects live in combat: Divine Protection joins `takenModifier`; healing taken gains a modifier
  (Vampiric Blood); the maximum health of an aura (Vampiric Blood) is given on apply and taken back
  when the aura ends, for bots and the human's character alike (the kit's Vampiric Blood uses it).
- Rule kind `defensive-at-power` (MechanicDef): a tank of its slots who holds the boss (his target)
  uses his next ready defensive once the boss's power reaches the playbook rule's `power` (default
  70), never while one of his own is still running. Saurfang's module offers it
  (`defensive-blood-power`, his Blood Power: +1 % damage per point, 72371); his playbook gives it to
  both tanks at 70. The inspector edits `power` like the other rule fields.

## 3. Seeing them

- The use is a `spell` event of the tank (the timeline marks it with the spell's icon).
- The 2D map rings a player under a defensive in green and draws its icon beside him.
- The 3D view plays the aura's own state kit where Spell.dbc gives one (FrameVisuals already plays the
  frame's auras).
- The raid frames show it as a green buff with its seconds.

## Not in this step

The bots' [I] output models (the open calibration): the cooldowns help the tanks; whether the raid
kills Saurfang is still decided by that calibration.
