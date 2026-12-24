// Every spec's buttons on the training dummy and in the three rooms, share 3 of 4 (tests/every-button.ts).
import { everyButton } from "./every-button.ts";

everyButton("dummy", 60, 2, 4);
for (const boss of ["marrowgar", "deathwhisper", "saurfang", "festergut", "rotface", "putricide", "council", "lanathel"]) everyButton(boss, 20, 2, 4);
