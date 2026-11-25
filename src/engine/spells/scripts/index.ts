// Every class's AzerothCore scripts, registered into hooks.ts at import (stage S1b on). runner.ts and rotation.ts import
// this file, not a class's, so that a new class's scripts are added here only (S2 on: the Death Knight's, the Druid's).
// scripts/casts.ts holds each script's declared casts and imports nothing; it is not a script file.

import "./mage.ts";
import "./deathknight.ts";
