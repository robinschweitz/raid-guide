#!/usr/bin/env bash
# Makes a reference character for the parity check (tools/parity-character.ts) through the reference
# client's character creation: back to character select, a new character of race and class buttons
# (CharacterCreateRaceButtonN, CharacterCreateClassButtonN as the glue screen numbers them), named.
#   bash tools/parity-create.sh Almaamanar 4 8 male      (gnome mage)
set -u
NAME="$1"; RACE="$2"; CLASS="$3"; GENDER="${4:-male}"
A="timeout 120 node tools/agent.ts"
# From the world, log out to character select.
$A lua "if Logout then Logout() end" >/dev/null 2>&1
for i in $(seq 1 30); do $A texts 2>/dev/null | grep -q '"text": "Neuen Charakter erstellen"' && break; sleep 3; done
$A click CharSelectCreateCharacterButton >/dev/null
sleep 2
$A click "CharacterCreateRaceButton$RACE" >/dev/null
if [ "$GENDER" = "female" ]; then $A click CharacterCreateGenderButtonFemale >/dev/null; else $A click CharacterCreateGenderButtonMale >/dev/null; fi
$A click "CharacterCreateClassButton$CLASS" >/dev/null
$A click CharacterCreateNameEdit >/dev/null
$A lua "CharacterCreateNameEdit:SetText('')" >/dev/null
$A type "$NAME" >/dev/null
$A click CharCreateOkayButton >/dev/null
for i in $(seq 1 20); do $A texts 2>/dev/null | grep -q "\"text\": \"$NAME\"" && { echo "made $NAME"; exit 0; }; sleep 3; done
echo "could not make $NAME" >&2
exit 1
