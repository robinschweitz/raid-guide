// Every class's AzerothCore scripts, registered into hooks.ts at import (stage S1b on). runner.ts and rotation.ts import
// this file, not a class's, so that a new class's scripts are added here only (S2 on: the Death Knight's, the Druid's; S3a2: the generic
// and item scripts the premades' items use; S3c1: the paladin's the model paladins reach; S5a4: the rogue's the boss debuffs reach; S7a: the Discipline Priest's;
// S8a1: the Marksmanship Hunter's).
// scripts/casts.ts holds each script's declared casts and imports nothing; it is not a script file.

import "./mage.ts";
import "./deathknight.ts";
import "./druid.ts";
import "./warlock.ts";
import "./shaman.ts";
import "./totems.ts";
import "./warrior.ts";
import "./generic.ts";
import "./items.ts";
import "./paladin.ts";
import "./rogue.ts";
import "./rogueSubtlety.ts";
import "./priest.ts";
import "./hunter.ts";
import "./hunterPet.ts";
import "./gargoyle.ts";
import "./ghoulPet.ts";
import "./deathknightUnholy.ts";
// The Frost Mage's Water Elemental (17 Dec 2026): after mage.ts, whose spell_mage_pet_scaling it extends.
import "./mageWaterElemental.ts";
import "./mageFrost.ts";
import "./hunterBeastMastery.ts";
