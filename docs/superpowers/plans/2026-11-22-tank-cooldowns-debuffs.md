# Tank cooldowns and the raid's debuffs: plan

Spec: `docs/superpowers/specs/2026-11-22-tank-cooldowns-debuffs-design.md`.

1. **Defensives in the engine** (`src/engine/defensives.ts`, `combat.ts`, `abilities.ts`, `types.ts`)
   - Test first (`tests/engine-defensives.test.ts`): Divine Protection halves damage taken; Vampiric
     Blood gives 15 % maximum health and takes it back when it ends, and heals 35 % more; a used
     defensive waits for its cooldown.
   - `Aura.health` (the maximum health it gave), `removeAura` takes it back; `healTakenModifier`;
     the kit's Vampiric Blood uses the shared function.
2. **The rule** (`boss.ts` MechanicDef `defensive-at-power`, `playbook.ts` Mechanic `power`, `bots.ts`,
   Saurfang's module and playbook, Inspector field, labels, BROWSER-TEXT)
   - Test: in a Saurfang run the tank who holds him uses Vampiric Blood (Death Knight) or Divine
     Protection (Paladin) once his Blood Power reaches 70, not before, and never two at once.
   - Golden: Marrowgar's 36 runs identical (his playbook has no such rule).
3. **Aura ends in the frames** (`recording.ts`), events and summaries unchanged, hashes renewed.
4. **Raid frames** (`src/tactics/RaidFrames.ts`, TacticsPage, main.ts icon keys, styles).
5. **The cooldowns seen**: 2D ring and icon (MapCanvas), timeline icon (Timeline), 3D state kit
   (check that FrameVisuals asks for the spells).
6. **Checks**: tests, typecheck, golden, the editor in the browser (raid frames, a tank's cooldown on
   map, timeline and 3D), the night report.
