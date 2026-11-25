#!/usr/bin/env bash
# Logs the reference client in and enters the world with a character (the parity check,
# tools/parity-character.ts): reload with autologin, wait for character select, pick, enter.
#   bash tools/parity-login.sh Valdris
set -u
NAME="$1"
A="timeout 120 node tools/agent.ts"
$A reload --search "?locale=deDE&autologin" >/dev/null 2>&1
for i in $(seq 1 30); do
  $A texts 2>/dev/null | grep -q "\"text\": \"$NAME\"" && break
  sleep 3
done
$A click "$NAME" >/dev/null
# A narrow page lays the delete button over "Welt betreten" (the click is refused): Enter does the same (CharacterSelect).
$A click "Welt betreten" >/dev/null 2>&1 || $A key ENTER >/dev/null
for i in $(seq 1 30); do
  $A lua "return UnitName('player')" 2>/dev/null | grep -q "\"$NAME\"" && { echo "in the world as $NAME"; exit 0; }
  sleep 3
done
echo "did not enter the world as $NAME" >&2
exit 1
