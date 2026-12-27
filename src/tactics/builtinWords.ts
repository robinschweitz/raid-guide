// The logic of everything the engine and the boss modules bring along, in words (the owner, 27 Dec 2026: "for really everything one should
// see how the logic is"): each ready-made rule kind and each general habit as numbered steps, as the code plays them. {v:key} is a number the
// owner may change (builtins.ts), {spells}, {units} and the like are filled with the game's names. A change of the engine's behaviour belongs here too.

import type { MechanicDef } from "../engine/boss.ts";
import type { Mechanic } from "../engine/playbook.ts";
import type { Habit } from "../engine/builtin.ts";
import type { ClientLocale } from "../locale/ClientLocale.ts";

type Kind = MechanicDef["rule"];
type Def<K extends Kind> = Extract<MechanicDef, { rule: K }>;
/** A rule kind's short name and its steps; they may depend on the kind's definition and the rule. */
type RuleWords = { [K in Kind]: { name: string; steps(def: Def<K>, rule: Mechanic): string[] } };
export interface Told { name: string; steps: string[] }

export interface BuiltinWords {
  logic: string; more: string; fixed: Told; fixedHint: string; alsoHolds: string; trigger: string;
  on: string; off: string; isOff: string; ready: string; readyHint: string; spells: string; units: string; unitsHint: string;
  killName: string; killNth: string; killWhat: string; killSteps: { nearest: string[]; farthest: string[] }; killTaunt: string; killUntaunted: string; killTanksOnly: string; killOffMain: string;
  killAdd: string; killRemove: string; killDefault: string; tauntIt: string; share: string; shares: { module: string; each: string; together: string }; place: string;
  helpers: string; helpersAll: string; orderHint: string; habitHint: string; threatRow: string; rotationHint: string; reactionHint: string; atPull: string; moment: { stage: string; health: string }; heroismAt: { pull: string; later: string };
  rules: RuleWords;
  habits: Record<Habit | "avoid aoe" | "set behind", Told>;
  /** What is part of the boss's module and cannot be switched: everywhere, then by boss. */
  always: string[];
}

const once = (who: string, spell: number, rest: string[]) => [`{moment}`, `${who.replace("{spell}", `{spell:${spell}}`)}`, ...rest];

const deDE: BuiltinWords = {
  logic: "So läuft es genau ab", more: "Weitere Einstellungen",
  fixed: { name: "Fest eingebaut", steps: [] }, fixedHint: "Das gehört zum Kampf selbst und lässt sich nicht ausschalten. Eigene Anweisungen für Plätze gehen vor, wo nichts anderes dabeisteht.",
  alsoHolds: "Zusätzlich muss gelten", trigger: "Fest: Das löst den Ablauf aus.",
  on: "Einschalten", off: "Ausschalten", isOff: "Ausgeschaltet: Kein Lauf benutzt diese Anweisung.",
  ready: "Fertige Abläufe für diesen Boss", readyHint: "Der Ablauf ist fertig. Gruppen, Werte und weitere Bedingungen änderst du danach.",
  spells: "Bei welchen Zaubern", units: "Bei welchen Adds", unitsHint: "Die Nummer ist die Reihenfolge.",
  killName: "Vor dem Boss angreifen", killNth: "Nr. {n}", killWhat: "{unit} vor dem Boss angreifen",
  killSteps: {
    nearest: ["{unit} lebt und ist von ihrem Platz aus in Reichweite.", "Sie greifen es vor dem Boss an, bei mehreren das nächste.", "Was weiter oben in der Reihenfolge steht und auch in Reichweite ist, kommt zuerst.", "Dorthin laufen sie nur, wenn eine Anweisung „Zu entfernten Adds laufen“ es sagt."],
    farthest: ["{unit} lebt und ist von ihrem Platz aus in Reichweite.", "Sie greifen es vor dem Boss an, bei mehreren das entfernteste (überkreuz).", "Was weiter oben in der Reihenfolge steht und auch in Reichweite ist, kommt zuerst.", "Dorthin laufen sie nur, wenn eine Anweisung „Zu entfernten Adds laufen“ es sagt."],
  },
  killTaunt: "Greift es jemanden an, der kein Tank ist, spottet es ein Tank dieser Gruppen aus bis zu 30 m Entfernung.",
  killUntaunted: "Kein Tank verbraucht seinen Spott dafür.",
  killTanksOnly: "Die anderen warten, bis ein Tank es hält.", killOffMain: "Der Haupttank lässt es dem anderen Tank.",
  killAdd: "+ Weiteres Add in die Reihenfolge", killRemove: "Aus der Reihenfolge nehmen", killDefault: "Standard des Bosses. Die erste Änderung macht die ganze Reihenfolge zu deiner eigenen.",
  tauntIt: "Tanks spotten es, wenn es frei herumläuft", share: "Bei mehreren gleichzeitig", shares: { module: "wie beim Boss vorgesehen", each: "aufteilen: jeder ein anderes", together: "alle auf dasselbe" }, place: "Platz in der Reihenfolge",
  helpers: "Höchstens so viele Helfer", helpersAll: "leer: alle", orderHint: "Die Nummer ist die Reihenfolge: Klicke eine Gruppe ab und wieder an, damit sie ans Ende rückt.",
  habitHint: "Das machen die Bots in jedem Kampf von selbst. Hier schaltest du es für diesen Boss aus.",
  threatRow: "Schadensklassen warten auf den Tank", rotationHint: "Was jeder zaubert und wie geheilt wird, steht bei „Schlachtzug“ → Spieler → „Rotation“.",
  reactionHint: "Ob eine Gruppe vor etwas flieht, steht bei ihrem Platz in der Phase unter „Weitere Einstellungen“.", atPull: "Der Kampf beginnt.", moment: { stage: "Diese Phase beginnt: {stage}.", health: "Der Boss hat höchstens {n} % Leben." }, heroismAt: { pull: "3 s nach dem Pull", later: "am Anfang von Phase 2" },
  rules: {
    reach: { name: "Zu entfernten Adds laufen", steps: (def) => [
      `Eines davon lebt und ist von ihrem Platz aus nicht in Reichweite: {units}.${def.loose ? " Es zählt nur, was kein Tank hält." : ""}`,
      `Sie laufen ${def.inOrder ? "zum ersten in dieser Reihenfolge" : "zum nächsten"}, bis sie {v:inside} m innerhalb ihrer Reichweite stehen.`, "Dort greifen sie an und gehen danach auf ihren Platz zurück."] },
    interrupt: { name: "Zauber unterbrechen", steps: () => ["Der Boss beginnt {spells}.", "Nach {v:delay} s unterbricht der erste dieser Spieler, dessen Unterbrechung bereit und in Reichweite ist.", "Zaubern gerade alle, bricht einer seinen eigenen Zauber dafür ab."] },
    "taunt-at-stacks": { name: "Tankwechsel", steps: () => ["Der Tank, den der Boss angreift, hat {v:stacks} Stapel {spells}.", "Ein anderer Tank dieser Gruppen, der weniger davon hat, spottet den Boss aus bis zu 30 m ab und ist ab dann Haupttank.", "Lässt sich der Boss nicht spotten, spielen diese Tanks beide auf Bedrohung, und wen er angreift, der ist Haupttank."] },
    "crowd-control": { name: "Übernommene Spieler kontrollieren", steps: () => ["Ein Spieler steht unter {spells}.", "Nach {v:delay} s nimmt ihn ein Spieler dieser Gruppen mit der Kontrolle seiner Klasse aus dem Kampf.", "Jeder Helfer hält nur einen."] },
    trap: { name: "Frostfalle legen", steps: () => ["{v:lead} s vor: {timer}.", "Die Jäger laufen zum Boss und legen dort {spell:13809}, wenn sie bereit ist.", "Danach springen sie per Rückzug auf ihren Platz zurück."] },
    gather: { name: "In Gruppen sammeln", steps: () => ["Ein Spieler hat {spells}.", "Jede Gruppe sammelt sich an ihrem Platz (unten).", "Eine Gruppe ohne den Effekt bekommt jemanden aus einer Gruppe mit zweien. Ein Tank wechselt nie.", "Brennt der Platz, rückt die ganze Gruppe gemeinsam daneben."] },
    kite: { name: "Add durch den Raum ziehen", steps: () => ["Eines davon lebt: {units}.", "Der Tank, den es angreift, sonst der nächste Tank dieser Gruppen, zieht es außen durch den Raum.", "Ist es auf {v:near} m heran, läuft er zum nächsten Platz, möglichst {v:far} m von ihm entfernt.", "Brennenden Boden meidet er dabei."] },
    lead: { name: "Zu einem Add bringen", steps: (def) => [`Ein Spieler hat {spells}${def.hunters.length ? " oder wird von {hunters} verfolgt" : ""}.`, `Er läuft zum nächsten davon: {to}.${def.hunters.length ? " Ist noch kein Verfolger da," : " Dort"} wartet er {v:near} m daneben.`, "Ist keines da, geht er an einen freien Platz am Rand.", "Danach geht er auf seinen Platz zurück."] },
    share: { name: "Schaden teilen", steps: () => ["{hunters} kommt oder hält jemanden mit {spells} fest.", "Solange sie noch wählt, sammeln sich alle weit weg von ihr.", "Dann stellen sich alle zu dem Festgehaltenen und sind {v:early} s vor ihrer Ankunft dort."] },
    outrun: { name: "Vor dem Verfolger weglaufen", steps: () => ["{hunters} verfolgt einen dieser Spieler.", "Ist sie näher als {v:rest} m, läuft er weg: über freien Boden und in der Nähe eines Heilers.", "Ist sie weiter weg, bleibt er stehen und kämpft.", "Die Heiler dieser Gruppen bleiben in seiner Reichweite."] },
    lure: { name: "Verfolger am Schlachtzug vorbeiführen", steps: () => ["{hunters} verfolgt einen dieser Spieler.", "Er läuft so, dass sie am Schlachtzug vorbeikommt: Mit jedem, den sie verbrennt, verliert sie einen Stapel.", "Erreicht sie ihn, steht er möglichst weit weg von den anderen."] },
    pass: { name: "Effekt weitergeben", steps: () => ["Ein Spieler hat {spells}.", "Er stellt sich abseits.", "Nach {v:lead} s läuft er zum nächsten Spieler, der sie noch nicht hatte und gerade frei ist."] },
    collect: { name: "Adds auf den Tank ziehen", steps: () => ["{units} lebt und ist noch nicht bei ihm.", "Der Tank dieser Gruppen trifft es aus bis zu 30 m, damit es ihm folgt. Nur zu weiter entfernten läuft er.", "Er sammelt höchstens {v:stacks} und steht sonst bei {of}."] },
    bite: { name: "Den Nächsten beißen", steps: () => ["Einer dieser Spieler hat Durst ({icon}).", "Nach {v:looks} s sucht er sich den Nächsten, der noch gebissen werden kann: zuerst aus der ersten dieser Gruppen, dort den nächsten.", "Wer gerade {busy} hat, kommt zuletzt.", "Er läuft hin und beißt. In den letzten 5 s läuft er auch durch Feuer."] },
    meet: { name: "Zusammenlaufen", steps: () => ["{spells} verbindet mehrere Spieler.", "Sie treffen sich auf freiem Boden in der Mitte zwischen ihnen.", "Dort bleiben sie, bis der Effekt endet."] },
    portal: { name: "Durch das Portal gehen", steps: () => ["Ein Portal erscheint.", "Jeder dieser Spieler bekommt sein eigenes und steht {v:early} s vor dem Öffnen davor.", "Auf der anderen Seite fliegt er immer zum nächsten Ziel, bis er zurück ist."] },
    cross: { name: "Die Welt wechseln", steps: (def) => def.way === "in" ? [`Ein Portal führt hinein${def.after?.length ? ", und auf ihrer Seite leben diese Adds nicht mehr: {after}" : ""}.`, "Der Tank geht zuerst, die anderen folgen, sobald er drüben ist.", "Sie nehmen das nächste Portal, möglichst eines, an dem es nicht brennt."]
      : ["Ein Portal führt zurück.", "Sie gehen durch das nächste, möglichst eines, an dem es nicht brennt."] },
    man: { name: "Geschütze besetzen", steps: () => ["Die Geschütze stehen bereit.", "Die ersten lebenden Spieler dieser Gruppen besetzen sie, je einer eines.", "Wer sitzt, behält seinen Platz, bis er hinausgeworfen wird."] },
    wheel: { name: "Den Strahlen ausweichen", steps: () => ["{v:lead} s vor {icon} geht es los.", "Alle stellen sich dorthin, wo keine Linie vorbeikommt, knapp hinter eine Kugel, und gehen so weit mit wie nötig.", "Wer den Boss hält, steht {v:distance} m von der Mitte und so, dass auch {v:flank} m daneben Platz für die anderen ist."] },
    outward: { name: "Nach außen tragen", steps: () => ["Ein Spieler hat {spells}.", "Er läuft sofort {v:distance} m von der Mitte weg, {v:aside}° zur Seite gedreht, über freien Boden und nicht neben ein Portal.", "Dort bleibt er, bis der Effekt weg ist."] },
    stand: { name: "Auf einen festen Platz gehen", steps: (def) => ["Ein Spieler hat {spells} oder ist das Ziel davon.", def.nearest ? "Er läuft zum nächsten dieser Plätze (unten)." : "Jeder bekommt einen eigenen dieser Plätze (unten).", "Dort bleibt er, bis der Effekt endet."] },
    shelter: { name: "Dahinter verstecken", steps: () => ["Bomben fallen, oder in der letzten Phase hat der Spieler {v:stacks} Stapel {spells}.", "Er stellt sich so, dass ein {icon} zwischen ihm und der Gefahr steht.", "In der letzten Phase bleibt er dort, bis seine Stapel weg sind. Wen der Boss angreift, der versteckt sich nicht."] },
    trail: { name: "An der Wand entlanglaufen", steps: () => ["Einem Spieler folgt {spells}.", "Er läuft zur Wand ({v:radius} m von der Mitte) und an ihr entlang.", "Dabei hält er sich weg von den anderen und von dem, was schon brennt."] },
    "taunt-near": { name: "Adds von Spielern wegspotten", steps: () => ["Eines davon ist auf {v:distance} m an einem Spieler, der kein Tank ist und den es angreift: {units}.", "Ein Tank dieser Gruppen spottet es aus bis zu 30 m Entfernung.", "Er hält es, bis es stirbt oder jemand anderen angreift."] },
    "defensive-at-power": { name: "Defensiv-Cooldowns ziehen", steps: () => ["Der Boss hat mindestens {v:power} Macht.", "Der Tank dieser Gruppen, den er angreift, zieht seinen nächsten bereiten Defensiv-Cooldown.", "Nie zwei gleichzeitig."] },
    heroism: { name: "{spell:32182}", steps: () => once("Ein lebender Schamane dieser Gruppen wirkt {spell}, einmal pro Versuch.", 32182, ["Es trifft alle in 100 m, die nicht {spell:57723} haben."]) },
    "divine-sacrifice": { name: "{spell:64205}", steps: () => once("Ein lebender Paladin dieser Gruppen wirkt {spell}, einmal pro Versuch.", 64205, []) },
    "power-infusion": { name: "{spell:10060}", steps: () => once("Ein lebender Priester dieser Gruppen wirkt {spell} auf {target}, einmal pro Versuch.", 10060, []) },
    "pain-suppression": { name: "{spell:33206}", steps: () => once("Ein lebender Priester dieser Gruppen wirkt {spell} auf {target}, einmal pro Versuch.", 33206, []) },
  },
  habits: {
    "avoid aoe": { name: "Aus Flächenschaden gehen", steps: ["Der Boden unter einem Spieler brennt oder wird gleich getroffen.", "Er läuft auf dem kürzesten freien Weg heraus.", "Liegt das Feld auf seinem Platz, wartet er am Rand, bis es weg ist."] },
    "set behind": { name: "Nahkampf geht hinter sein Ziel", steps: ["Ein Nahkämpfer steht vor seinem Ziel und wird nicht selbst davon angegriffen.", "Er geht hinter das Ziel, außen um Gefahren herum."] },
    "loose-taunt": { name: "Tanks spotten freie Adds", steps: ["Ein Add aus der Reihenfolge eines Tanks greift jemanden an, der kein Tank ist.", "Der Tank spottet das nächste davon aus bis zu 30 m Entfernung, höchstens alle 8 s."] },
    "taunt-back": { name: "Tanks holen ihr Ziel zurück", steps: ["Das Ziel eines Tanks greift jemand anderen an.", "Er spottet es sofort zurück. Hält es schon ein anderer Tank, lässt er es ihm, außer er ist der Haupttank."] },
    "loose-first": { name: "Tanks nehmen zuerst freie Adds", steps: ["Ein Add hat keinen Tank: Der Tank greift es zuerst an, auch aus 20 m Entfernung.", "Hält er alle, schlägt er das mit der wenigsten Bedrohung auf ihn.", "Ausgeschaltet geht er einfach nach der Reihenfolge."] },
    "keep-taunt": { name: "Spott für den Tankwechsel aufheben", steps: ["Ein Tankwechsel steht in weniger als 8,5 s an.", "Der freie Tank benutzt seinen Spott bis dahin für nichts anderes."] },
    "threat-drop": { name: "Bedrohung abbauen", steps: ["Ein Spieler hat fast so viel Bedrohung wie der Tank oder wird schon angegriffen.", "Er benutzt den Zauber seiner Klasse dagegen: {spell:5384}, {spell:48659}, {spell:26889}, {spell:29858}, {spell:586}, {spell:48575} oder {spell:1038}."] },
    "raid-heroism": { name: "{spell:32182} ohne eigene Anweisung", steps: ["Es gibt keine Anweisung für {spell:32182}, und ein Schamane ist dabei.", "Er wirkt es {heroismAt}.", "Spielst du selbst den Schamanen, überlassen es dir die Bots."] },
    "come-back": { name: "Wiederbelebung annehmen", steps: ["Ein gefallener Bot bekommt eine Wiederbelebung angeboten: Er nimmt sie nach 1 s an.", "Hat er selbst eine, etwa durch einen Seelenstein, benutzt er sie nach 3 s, aber nicht in brennenden Boden."] },
    "working-range": { name: "Fernkampf und Heiler bleiben in Reichweite", steps: ["Der Platz eines Heilers oder Fernkämpfers brennt oder liegt zu weit weg.", "Er sucht sich einen freien Platz: Heiler höchstens 33 m vom Tank, Fernkämpfer höchstens 28 m vom Boss."] },
    "lead-clear": { name: "Tank führt den Boss auf freien Boden", steps: ["Rund um den Boss brennt zu viel Boden für den Nahkampf.", "Der Tank geht mit ihm bis zu 36 m weiter, bis um ihn herum wieder Platz ist."] },
    "heal-first": { name: "Heiler schauen zuerst auf Gefährdete", steps: ["Ein Spieler bekommt gleich sicher viel Schaden durch den Kampf.", "Die Heiler behandeln ihn, als hätte er schon weniger Leben, und heilen ihn früher."] },
    "cure-waits": { name: "Heiler warten mit dem Entzaubern", steps: ["Ein Effekt richtet Schaden an, wenn er an der falschen Stelle endet.", "Die Heiler entfernen ihn erst, wenn sein Träger richtig steht, oder nach einer Höchstzeit."] },
    "out-of-fronts": { name: "Aus dem Kegel laufen", steps: ["Jemand wirkt nach vorn, etwa ein Sprühen oder eine Schockwelle.", "Alle außer dem Tank, den es trifft, verlassen den Kegel über die nähere Seite."] },
    apart: { name: "Beim Ausweichen Abstand halten", steps: ["Der Platz eines Spielers brennt.", "Er weicht so aus, dass er niemandem zu nahe kommt, den ein Effekt mittreffen würde."] },
    "keep-off": { name: "Nicht vor oder hinter den Boss laufen", steps: ["Ein Spieler, der kein Tank ist, muss ausweichen oder läuft zu seinem Platz.", "Er meidet dabei den Bereich vor dem Boss und den hinter seinem Schwanz."] },
  },
  always: ["Ein Druide bricht {spell:48467} ab, wenn weniger als drei Gegner darin stehen."],
};

const enGB: BuiltinWords = {
  logic: "Exactly how it goes", more: "More settings",
  fixed: { name: "Built in", steps: [] }, fixedHint: "This is part of the fight itself and cannot be switched off. Your own orders for places come first unless said otherwise.",
  alsoHolds: "And this has to hold", trigger: "Fixed: this is what sets it off.",
  on: "Switch on", off: "Switch off", isOff: "Switched off: no run uses this order.",
  ready: "Ready-made for this boss", readyHint: "How it goes is ready. You change its groups, numbers and further conditions afterwards.",
  spells: "At which spells", units: "At which adds", unitsHint: "The number is the order.",
  killName: "Attack before the boss", killNth: "No. {n}", killWhat: "attack {unit} before the boss",
  killSteps: {
    nearest: ["{unit} is alive and in reach from their place.", "They attack it before the boss, of several the nearest.", "What stands higher in the order and is in reach too comes first.", "They only walk there if an order \"Go to far adds\" says so."],
    farthest: ["{unit} is alive and in reach from their place.", "They attack it before the boss, of several the farthest (crossed).", "What stands higher in the order and is in reach too comes first.", "They only walk there if an order \"Go to far adds\" says so."],
  },
  killTaunt: "If it attacks someone who is not a tank, a tank of these groups taunts it from up to 30 yd.",
  killUntaunted: "No tank spends his taunt on it.",
  killTanksOnly: "The others wait until a tank holds it.", killOffMain: "The main tank leaves it to the other tank.",
  killAdd: "+ Another add for the order", killRemove: "Take out of the order", killDefault: "The boss's default. The first change makes the whole order your own.",
  tauntIt: "Tanks taunt it when it runs loose", share: "Several at once", shares: { module: "as the boss has it", each: "share out: each another one", together: "all at the same one" }, place: "Place in the order",
  helpers: "At most this many helpers", helpersAll: "empty: all", orderHint: "The number is the order: click a group off and on again to move it to the end.",
  habitHint: "The bots do this by themselves in every fight. Here you switch it off for this boss.",
  threatRow: "Damage dealers wait for the tank", rotationHint: "What each one casts and how they heal is under \"Raid\" → player → \"Rotation\".",
  reactionHint: "Whether a group runs from something is with its place in the phase, under \"More settings\".", atPull: "The fight begins.", moment: { stage: "This phase begins: {stage}.", health: "The boss has {n} % health at most." }, heroismAt: { pull: "3 s after the pull", later: "at the start of phase 2" },
  rules: {
    reach: { name: "Go to far adds", steps: (def) => [
      `One of these is alive and out of reach from their place: {units}.${def.loose ? " Only one that no tank holds counts." : ""}`,
      `They go to the ${def.inOrder ? "first in this order" : "nearest"} until they are {v:inside} yd within their reach.`, "There they attack, and then go back to their place."] },
    interrupt: { name: "Interrupt a spell", steps: () => ["The boss begins {spells}.", "After {v:delay} s the first of these players whose interrupt is ready and in range interrupts it.", "If all of them are casting, one breaks off his own cast for it."] },
    "taunt-at-stacks": { name: "Tank swap", steps: () => ["The tank the boss attacks has {v:stacks} stacks of {spells}.", "Another tank of these groups with fewer of them taunts the boss from up to 30 yd and is the main tank from then on.", "If the boss cannot be taunted, these tanks both play for threat, and whomever he attacks is the main tank."] },
    "crowd-control": { name: "Control charmed players", steps: () => ["A player is under {spells}.", "After {v:delay} s a player of these groups takes them out with the crowd control of his class.", "Each helper holds only one."] },
    trap: { name: "Lay a frost trap", steps: () => ["{v:lead} s before: {timer}.", "The hunters run to the boss and lay {spell:13809} there if it is ready.", "Then they Disengage back to their place."] },
    gather: { name: "Gather in groups", steps: () => ["A player has {spells}.", "Each group gathers at its place (below).", "A group without the effect gets someone from a group with two. A tank never changes.", "If the place burns, the whole group steps beside it together."] },
    kite: { name: "Draw an add round the room", steps: () => ["One of these is alive: {units}.", "The tank it attacks, else the nearest tank of these groups, draws it round the outside of the room.", "Once it is within {v:near} yd he goes on to the next place, {v:far} yd from it if possible.", "He avoids burning ground on the way."] },
    lead: { name: "Bring it to an add", steps: (def) => [`A player has {spells}${def.hunters.length ? " or is followed by {hunters}" : ""}.`, `They run to the nearest of these: {to}.${def.hunters.length ? " While nothing follows them yet" : " There"} they wait {v:near} yd beside it.`, "If there is none, they go to a clear place at the edge.", "Then they go back to their place."] },
    share: { name: "Share the damage", steps: () => ["{hunters} comes or holds someone with {spells}.", "While it still chooses, everyone gathers far from it.", "Then everyone stands with whom it holds, there {v:early} s before it arrives."] },
    outrun: { name: "Run from the hunter", steps: () => ["{hunters} follows one of these players.", "If it is nearer than {v:rest} yd they run: over clear ground and near a healer.", "If it is farther away they stand and fight.", "The healers of these groups stay in range of them."] },
    lure: { name: "Lead the hunter past the raid", steps: () => ["{hunters} follows one of these players.", "They run so that it passes the raid: it loses a stack with everyone it burns.", "When it reaches them they are as far from the others as possible."] },
    pass: { name: "Hand an effect on", steps: () => ["A player has {spells}.", "They stand aside.", "After {v:lead} s they run to the nearest player who has not had it yet and is free."] },
    collect: { name: "Draw adds onto the tank", steps: () => ["{units} is alive and not with him yet.", "The tank of these groups hits it from up to 30 yd so that it follows him. He only walks to those farther away.", "He collects {v:stacks} at most and otherwise stands by {of}."] },
    bite: { name: "Bite the next one", steps: () => ["One of these players is thirsty ({icon}).", "After {v:looks} s they pick the next one who can still be bitten: from the first of these groups first, the nearest there.", "Whoever has {busy} comes last.", "They run there and bite. In the last 5 s they run through fire too."] },
    meet: { name: "Run together", steps: () => ["{spells} binds several players.", "They meet on clear ground in the middle between them.", "They stay there until the effect ends."] },
    portal: { name: "Go through the portal", steps: () => ["A portal appears.", "Each of these players gets their own and stands at it {v:early} s before it opens.", "On the other side they always fly to the nearest goal until they are back."] },
    cross: { name: "Change worlds", steps: (def) => def.way === "in" ? [`A portal leads in${def.after?.length ? ", and on their side none of these adds is alive: {after}" : ""}.`, "The tank goes first, the others follow once he is over there.", "They take the nearest portal, if possible one where nothing burns."]
      : ["A portal leads back.", "They go through the nearest, if possible one where nothing burns."] },
    man: { name: "Man the guns", steps: () => ["The guns are ready.", "The first living players of these groups man them, one each.", "Whoever sits keeps their place until thrown out."] },
    wheel: { name: "Avoid the beams", steps: () => ["{v:lead} s before {icon} it begins.", "Everyone stands where no line passes, just behind an orb, and walks along as far as needed.", "Whoever holds the boss stands {v:distance} yd from the middle and so that there is room for the others {v:flank} yd beside him."] },
    outward: { name: "Carry it outward", steps: () => ["A player has {spells}.", "They run {v:distance} yd from the middle at once, turned {v:aside}° aside, over clear ground and not beside a portal.", "They stay there until the effect is gone."] },
    stand: { name: "Go to a fixed place", steps: (def) => ["A player has {spells} or is its target.", def.nearest ? "They run to the nearest of these places (below)." : "Each gets one of these places of their own (below).", "They stay there until the effect ends."] },
    shelter: { name: "Hide behind it", steps: () => ["Bombs fall, or in the last phase the player has {v:stacks} stacks of {spells}.", "They stand so that an {icon} is between them and the danger.", "In the last phase they stay until their stacks are gone. Whomever the boss attacks does not hide."] },
    trail: { name: "Run along the wall", steps: () => ["{spells} follows a player.", "They run to the wall ({v:radius} yd from the middle) and along it.", "They keep away from the others and from what burns already."] },
    "taunt-near": { name: "Taunt adds off players", steps: () => ["One of these is within {v:distance} yd of a player it attacks who is not a tank: {units}.", "A tank of these groups taunts it from up to 30 yd.", "He holds it until it dies or attacks someone else."] },
    "defensive-at-power": { name: "Use defensive cooldowns", steps: () => ["The boss has at least {v:power} power.", "The tank of these groups he attacks uses his next ready defensive cooldown.", "Never two at once."] },
    heroism: { name: "{spell:32182}", steps: () => once("A living shaman of these groups casts {spell}, once per attempt.", 32182, ["It reaches everyone within 100 yd without {spell:57723}."]) },
    "divine-sacrifice": { name: "{spell:64205}", steps: () => once("A living paladin of these groups casts {spell}, once per attempt.", 64205, []) },
    "power-infusion": { name: "{spell:10060}", steps: () => once("A living priest of these groups casts {spell} on {target}, once per attempt.", 10060, []) },
    "pain-suppression": { name: "{spell:33206}", steps: () => once("A living priest of these groups casts {spell} on {target}, once per attempt.", 33206, []) },
  },
  habits: {
    "avoid aoe": { name: "Out of area damage", steps: ["The ground under a player burns or is about to be hit.", "They leave it by the shortest clear way.", "If it lies on their place, they wait at its edge until it is gone."] },
    "set behind": { name: "Melee step behind their target", steps: ["A melee player stands before their target and is not attacked by it.", "They go behind it, round what is dangerous."] },
    "loose-taunt": { name: "Tanks taunt loose adds", steps: ["An add of a tank's kill order attacks someone who is not a tank.", "The tank taunts the nearest of them from up to 30 yd, every 8 s at most."] },
    "taunt-back": { name: "Tanks take their target back", steps: ["A tank's target attacks someone else.", "He taunts it back at once. If another tank holds it he leaves it to him, unless he is the main tank."] },
    "loose-first": { name: "Tanks take loose adds first", steps: ["An add has no tank: the tank attacks it first, even from 20 yd.", "If he holds them all, he hits the one with the least threat on him.", "Switched off, he simply follows the kill order."] },
    "keep-taunt": { name: "Keep the taunt for the tank swap", steps: ["A tank swap is due in less than 8.5 s.", "Until then the free tank uses his taunt for nothing else."] },
    "threat-drop": { name: "Drop threat", steps: ["A player has almost as much threat as the tank, or is attacked already.", "They use their class's spell against it: {spell:5384}, {spell:48659}, {spell:26889}, {spell:29858}, {spell:586}, {spell:48575} or {spell:1038}."] },
    "raid-heroism": { name: "{spell:32182} without an order", steps: ["There is no order for {spell:32182}, and a shaman is in the raid.", "They cast it {heroismAt}.", "If you play the shaman yourself, the bots leave it to you."] },
    "come-back": { name: "Accept a resurrection", steps: ["A fallen bot is offered a resurrection: they accept it after 1 s.", "If they have their own, a Soulstone's for example, they use it after 3 s, but not into burning ground."] },
    "working-range": { name: "Ranged and healers stay in range", steps: ["The place of a healer or a ranged player burns or is too far away.", "They look for a clear place: healers at most 33 yd from the tank, ranged at most 28 yd from the boss."] },
    "lead-clear": { name: "The tank leads the boss to clear ground", steps: ["Too much ground burns round the boss for the melee.", "The tank walks him up to 36 yd on, until there is room round him again."] },
    "heal-first": { name: "Healers look at the endangered first", steps: ["A player is sure to take much damage from the fight soon.", "The healers treat them as if they had less health already and heal them earlier."] },
    "cure-waits": { name: "Healers wait with dispels", steps: ["An effect does harm if it ends in the wrong place.", "The healers only remove it once its bearer stands right, or after a longest time."] },
    "out-of-fronts": { name: "Leave the cone", steps: ["Someone casts to the front, a spray or a shockwave for example.", "Everyone but the tank it hits leaves the cone by the nearer side."] },
    apart: { name: "Keep a distance when stepping aside", steps: ["A player's place burns.", "They step aside so that they come too near to nobody whom an effect would hit as well."] },
    "keep-off": { name: "Do not run before or behind the boss", steps: ["A player who is no tank has to step aside or walks to their place.", "They avoid the ground before the boss and behind his tail."] },
  },
  always: ["A druid stops {spell:48467} when fewer than three enemies stand in it."],
};

export const BUILTIN_WORDS: Record<ClientLocale, BuiltinWords> = { enGB, deDE };

/** The spells the words above name themselves, for the names the page loads. */
export function builtinSpells(): number[] {
  const text = JSON.stringify(Object.values(BUILTIN_WORDS).map((w) => [w.habits, w.always]));
  // Those of the rules' steps: the frost trap, Exhaustion, and the four cooldowns.
  return [...new Set([...[...text.matchAll(/\{spell:(\d+)\}/g)].map((m) => Number(m[1])), 13809, 57723, 32182, 64205, 10060, 33206])];
}
