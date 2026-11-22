// Prints what Spell.dbc says about spells, for the engine's boss sheets: name, cast time, duration,
// radius, tick rate, base points and trigger spells per effect, max targets.
//   node tools/spell-dump.ts 69140 69146 69065
// The client directory is CLIENT_DIR from the gateway's configuration (.env), as the gateway reads it.

import { loadGatewayConfig } from "../src/gateway/config.ts";
import { ClientFiles } from "../src/gateway/ClientFiles.ts";
import { SpellRecords } from "../src/gateway/SpellRecords.ts";

const ids = process.argv.slice(2).map(Number).filter((id) => id > 0);
if (!ids.length) {
  console.error("usage: node tools/spell-dump.ts <spell id> …");
  process.exit(1);
}
const config = loadGatewayConfig();
const records = await new SpellRecords(new ClientFiles(config.clientDirectory)).records("enGB", ids);
for (const record of records) {
  const text = record.text;
  console.log(JSON.stringify({
    id: record.id, name: record.name, castTime: record.castTime, maxRange: record.maxRange,
    duration: text.duration, maxTargets: text.maxTargets, recovery: text.recoveryTime, categoryRecovery: text.categoryRecoveryTime, stacks: text.stackAmount,
    effects: text.effects.filter((e) => e.effect !== 0),
  }));
}
