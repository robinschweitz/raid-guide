// The tactics editor's look (one dark theme; the game's gold for the title and pressed buttons).

export const CSS = `
body { margin: 0; background: #0b0e13; color: #dde3ea; font: 13px system-ui, sans-serif; }
#tactics { position: fixed; inset: 0; display: grid; grid-template-rows: auto 1fr auto; grid-template-columns: minmax(0, 1fr); }
#tactics .top { display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: #131820; border-bottom: 1px solid #262e3a; flex-wrap: nowrap; white-space: nowrap; min-width: 0; overflow: hidden; }
#tactics .top select.boss { width: auto; max-width: 220px; }
#tactics .top h1 { font-size: 16px; margin: 0 8px 0 0; color: #ffd200; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
#tactics .top > :not(h1):not(.status):not(.spacer) { flex: none; }
#tactics .group { display: flex; gap: 2px; }
#tactics button { font: inherit; color: #dde3ea; background: #1c232d; border: 1px solid #333d4b; border-radius: 5px; padding: 4px 10px; cursor: pointer; }
#tactics button:hover:not(:disabled) { border-color: #8fb3d9; }
#tactics button[aria-pressed="true"] { border-color: #ffd200; color: #fff; background: #2a2614; }
#tactics button:disabled { opacity: .45; cursor: default; }
#tactics button.primary { border-color: #ffd200; }
#tactics .top .spacer { flex: 1; }
#tactics .status { color: #7d8794; font-size: 11px; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
#tactics .status.dirty { color: #ffcc55; }
@media (max-width: 1279px) { #tactics .status { display: none; } }
@media (max-width: 1099px) { #tactics .top h1 { display: none; } }
/* The run's switches take a second line rather than push the save button out. */
@media (max-width: 1519px) { #tactics .top { flex-wrap: wrap; } }
#tactics .body { display: grid; grid-template-columns: 270px minmax(0, 1fr) 330px; min-height: 0; }
#tactics aside { overflow: auto; padding: 8px 10px; background: #10141b; }
#tactics aside.left { border-right: 1px solid #262e3a; }
#tactics aside.right { border-left: 1px solid #262e3a; }
#tactics h3 { font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #8fb3d9; margin: 12px 0 6px; }
#tactics ul { list-style: none; margin: 0; padding: 0; }
#tactics li { display: grid; grid-template-columns: 4px 20px 1fr auto; align-items: center; column-gap: 8px; padding: 5px 6px; border-radius: 4px; cursor: pointer; }
#tactics li:hover { background: #1a212b; }
#tactics li.selected { background: #26303d; outline: 1px solid #4a5a70; }
#tactics li.off { opacity: .4; }
/* The stage holding at the timeline's moment: a green bar and green name (the bots follow it now). */
#tactics li.active { box-shadow: inset 3px 0 0 #54d36a; background: rgba(84, 211, 106, 0.10); }
#tactics li.active > span:nth-child(3) { color: #8fe39d; font-weight: 600; }
#tactics .chip { width: 4px; height: 18px; border-radius: 2px; }
#tactics .badge { font-size: 10px; color: #9aa4b2; border: 1px solid #3a4452; border-radius: 3px; padding: 0 4px; }
#tactics main { position: relative; min-width: 0; background: #0d1117; }
#tactics main canvas[hidden], #tactics .room-toggle[hidden] { display: none; }
#tactics main canvas.room { filter: brightness(0.62) saturate(0.85); pointer-events: none; }
#tactics .map-toggles { position: absolute; left: 10px; right: 104px; top: 8px; z-index: 2; display: flex; gap: 6px; pointer-events: none; }
#tactics .map-toggles label { pointer-events: auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#tactics .map-toggles label[hidden] { display: none; }
#tactics .room-toggle, #tactics .aura-toggle, #tactics .add-toggle { font-size: 12px; background: rgba(13,17,23,.75); border: 1px solid #333d4b; border-radius: 5px; padding: 3px 8px; cursor: pointer; }
#tactics main canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
#tactics .field { display: grid; gap: 3px; margin: 7px 0; }
#tactics .field label { color: #9aa4b2; font-size: 11px; }
#tactics input, #tactics select, #tactics textarea { box-sizing: border-box; width: 100%; min-width: 0; font: inherit; color: #dde3ea; background: #0b0e13; border: 1px solid #333d4b; border-radius: 4px; padding: 4px 6px; }
#tactics input[type="checkbox"] { width: auto; }
#tactics textarea { min-height: 52px; resize: vertical; }
#tactics .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
#tactics .hint { color: #8b95a3; font-size: 11px; margin: 6px 0; }
#tactics li canvas.icon { border-radius: 3px; }
#tactics li .noicon { width: 20px; }
#tactics .checks-list { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 8px; font-size: 12px; }
#tactics .missing { color: #ffb36b; font-size: 11px; margin-top: 2px; }
#tactics .why { color: #b9c4d0; font-size: 12px; margin: 3px 0; }
#tactics .check { display: flex; justify-content: space-between; gap: 8px; padding: 3px 0; border-bottom: 1px solid #1d242e; }
#tactics .check span:last-child { text-align: right; color: #fff; }
#tactics .check.bad span:last-child { color: #ff7b7b; }
#tactics .bottom { display: grid; grid-template-rows: auto auto; gap: 4px; padding: 6px 12px 8px; background: #131820; border-top: 1px solid #262e3a; }
#tactics .tl-head { display: flex; align-items: center; gap: 12px; }
#tactics .bottom canvas { width: 100%; height: 64px; display: block; cursor: pointer; border-radius: 4px; }
#tactics .time { font-variant-numeric: tabular-nums; color: #c9d2dc; }
#tactics .tabs { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 2px; margin: 2px 0 8px; position: sticky; top: -8px; background: #10141b; padding-top: 6px; z-index: 1; }
#tactics .tabs button { padding: 5px 2px; position: relative; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#tactics .tabs button[hidden] { display: none; }
#tactics ol.rotation { list-style: none; margin: 6px 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
#tactics li.rotation-entry { display: block; cursor: default; background: #161b22; border: 1px solid #262e3a; border-radius: 4px; padding: 4px 6px; }
#tactics li.rotation-entry:hover { background: #161b22; }
#tactics li.rotation-entry.off { opacity: .55; }
#tactics li.rotation-entry.bad, #tactics .rotation-cond.bad { border-color: #ffb36b; }
#tactics .rotation-head { display: flex; align-items: center; gap: 6px; }
#tactics .rotation-head .rotation-name, #tactics .rotation-head select { flex: 1; min-width: 0; }
#tactics .rotation-words { margin: 3px 0 0; }
#tactics .rotation-trace .why.chosen { color: #8fe39d; font-weight: 600; }
#tactics .rotation-buttons { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
#tactics .rotation-buttons button { padding: 2px 8px; }
#tactics .rotation-cond { display: grid; grid-template-columns: 1fr 1fr; gap: 3px; margin-top: 4px; padding: 4px 0 0; border-top: 1px dashed #262e3a; border-left: 2px solid transparent; }
#tactics .rotation-cond button { padding: 2px 8px; justify-self: end; }
#tactics .tabs button.missing-dot::after { content: ""; position: absolute; top: 4px; right: 5px; width: 7px; height: 7px; border-radius: 50%; background: #ffb36b; }
#tactics main canvas.room.mode-3d { filter: none; }
#tactics main canvas.overlay3d { cursor: default; }
#tactics .view-switch { position: absolute; right: 10px; top: 8px; display: flex; gap: 2px; z-index: 2; }
#tactics .realm-switch { position: absolute; left: 50%; transform: translateX(-50%); bottom: 10px; display: flex; gap: 2px; z-index: 2; }
#tactics .realm-switch[hidden] { display: none; }
#tactics .realm-switch button { padding: 3px 12px; background: rgba(13,17,23,.85); }
#tactics .view-switch button { padding: 3px 12px; background: rgba(13,17,23,.85); }
#tactics .hint.inactive { color: #ffcc55; }
#tactics .meter .pair button[aria-pressed="true"] { border-color: #ffd200; color: #ffd200; }
#tactics .meter .check-line { display: block; margin: 6px 0; font-size: 12px; }
#tactics .meter-rows { display: flex; flex-direction: column; gap: 2px; margin: 6px 0; }
#tactics .meter-row { position: relative; display: flex; justify-content: space-between; gap: 8px; padding: 2px 6px; font-size: 12px; background: #161b22; border-radius: 2px; cursor: pointer; overflow: hidden; }
#tactics .meter-row.part { cursor: default; margin-top: 2px; }
#tactics .meter-row.selected { outline: 1px solid #ffd200; }
#tactics .meter-row i { position: absolute; inset: 0 auto 0 0; opacity: .45; }
#tactics .meter-row span { position: relative; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 0 2px #000; }
#tactics .meter-row .v { flex: none; }
#tactics .meter-counts { color: #8b95a3; font-size: 11px; margin: 0 6px 4px; }
#tactics .boss-frames { position: absolute; right: 10px; top: 40px; z-index: 2; display: flex; flex-direction: column; gap: 4px; width: 210px; pointer-events: none; font-size: 11px; }
#tactics .boss-frame { background: rgba(13,17,23,.85); border: 1px solid #333d4b; border-radius: 3px; padding: 3px; }
#tactics .boss-frame.boss { border-color: #8a1010; }
#tactics .boss-frame .bar { position: relative; height: 16px; background: #000; overflow: hidden; display: flex; justify-content: space-between; align-items: center; padding: 0 4px; }
#tactics .boss-frame .bar.power { height: 10px; margin-top: 2px; font-size: 9px; justify-content: flex-end; }
#tactics .boss-frame .bar i { position: absolute; inset: 0 auto 0 0; }
#tactics .boss-frame .bar.hp i { background: #b02020; }
#tactics .boss-frame .bar.power.energy i { background: #c8c020; }
#tactics .boss-frame .bar.power.rage i { background: #c02020; }
#tactics .boss-frame .bar.power.mana i { background: #2850d0; }
#tactics .boss-frame .bar span { position: relative; color: #fff; text-shadow: 0 0 2px #000, 0 0 2px #000; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#tactics .boss-frame .auras { display: flex; gap: 2px; margin-top: 2px; }
#tactics .boss-frame .aura { position: relative; width: 16px; height: 16px; border: 1px solid #e03030; pointer-events: auto; }
#tactics .boss-frame .aura .icon { display: block; }
#tactics .boss-frame .aura span { position: absolute; right: 0; bottom: -1px; font-size: 9px; font-weight: bold; color: #fff; text-shadow: 0 0 2px #000; }
#tactics .boss-frames .more { color: #aab; padding-left: 4px; }
#tactics .raid-frames { position: absolute; left: 10px; top: 38px; z-index: 2; display: flex; flex-direction: column; gap: 2px; pointer-events: none; font-size: 11px; }
#tactics .raid-frames[hidden] { display: none; }
#tactics .raid-frame { display: flex; align-items: center; gap: 4px; }
#tactics .raid-frame .hp { position: relative; width: 104px; height: 18px; background: rgba(13,17,23,.85); border: 1px solid #333d4b; border-radius: 2px; overflow: hidden; }
#tactics .raid-frame .hp i { position: absolute; inset: 0 auto 0 0; opacity: .75; }
#tactics .raid-frame .hp span { position: relative; padding-left: 4px; line-height: 18px; color: #fff; text-shadow: 0 0 2px #000, 0 0 2px #000; }
#tactics .raid-frame.dead .hp span { color: #888; }
#tactics .raid-frame .auras { display: flex; gap: 2px; }
#tactics .raid-frame .aura { position: relative; width: 18px; height: 18px; border: 1px solid; border-radius: 2px; pointer-events: auto; }
#tactics .raid-frame .aura.debuff { border-color: #e03030; }
#tactics .raid-frame .aura.own { border-color: #40d040; }
#tactics .raid-frame .aura .icon { display: block; }
#tactics .raid-frame .aura span { position: absolute; right: 0; bottom: -1px; font-size: 10px; font-weight: bold; color: #fff; text-shadow: 0 0 2px #000, 0 0 2px #000; }
#tactics .top details.view { position: relative; }
#tactics .top details.view > summary, #tactics details.block > summary, #tactics details.more > summary { cursor: pointer; color: #b9c4d0; }
#tactics .top details.view > div { position: absolute; top: 28px; left: 0; z-index: 6; display: grid; gap: 8px; padding: 10px 12px; background: #161c25; border: 1px solid #3a4658; border-radius: 6px; }
#tactics .top:has(details.view[open]) { overflow: visible; }
#tactics .body { grid-template-columns: 300px minmax(0, 1fr) 360px; }
#tactics [hidden] { display: none !important; }
#tactics .new-order { width: 100%; padding: 9px; font-size: 14px; font-weight: 600; background: #2a2614; }
#tactics .order-search { margin: 8px 0; }
#tactics details.moment { border-top: 1px solid #1d242e; }
#tactics details.moment > summary { display: flex; align-items: center; gap: 8px; padding: 7px 4px; cursor: pointer; list-style: none; border-radius: 4px; }
#tactics details.moment > summary:hover { background: #1a212b; }
#tactics details.moment > summary .moment-name { flex: 1; min-width: 0; font-weight: 600; }
#tactics details.moment > summary.active { background: rgba(84, 211, 106, 0.10); box-shadow: inset 3px 0 0 #54d36a; }
#tactics details.moment > summary.active .moment-name { color: #8fe39d; }
#tactics details.moment li { grid-template-columns: 0 20px 1fr auto; }
#tactics details.fold > summary { display: flex; align-items: center; gap: 6px; margin: 4px 0 2px; padding: 4px; cursor: pointer; list-style: none; border-radius: 4px; font-size: 11px; font-weight: 600; color: #8fb3d9; }
#tactics details.fold > summary::before { content: "▾"; }
#tactics details.fold:not([open]) > summary::before { content: "▸"; }
#tactics details.fold > summary:hover { background: #1a212b; }
#tactics details.fold > summary span:not(.badge) { flex: 1; min-width: 0; }
#tactics details.fold[open] > summary .badge { visibility: hidden; }
#tactics details.fold > summary.active { color: #8fe39d; }
#tactics .fold-all::before { content: "⇅"; }
#tactics details.moment.drop { outline: 2px dashed #ffd200; border-radius: 4px; }
#tactics details.moment li[draggable="true"] { cursor: grab; }
#tactics details.moment li.fixed { color: #9aa4b2; font-size: 12px; }
#tactics details.moment li .lock { font-size: 11px; opacity: .7; margin: 0 4px; }
#tactics details.moment summary .small { padding: 0 6px; font-size: 11px; line-height: 18px; min-width: 20px; }
#tactics details.moment summary input.group-name { flex: 1; min-width: 0; padding: 2px 6px; }
#tactics details.moment.rest { border-top-color: #3a4658; }
#tactics .effect:not(:empty) { margin: 8px 0; padding: 8px 10px; background: #161b22; border: 1px solid #3a4658; border-radius: 6px; }
#tactics .effect-title { font-weight: 600; margin-bottom: 4px; }
#tactics .effect-head { display: flex; gap: 6px; margin-bottom: 4px; }
#tactics .effect-head .effect-nth { flex: 1; }
#tactics .effect-line { padding: 2px 0; }
#tactics .spot { display: grid; grid-template-columns: 20px 1fr 1fr 28px; gap: 6px; align-items: center; margin: 4px 0; }
#tactics .spot button { padding: 2px 0; }
#tactics details.moment li small { display: block; color: #8b95a3; font-size: 11px; }
#tactics details.block { border-top: 1px solid #262e3a; margin-top: 10px; padding-top: 8px; }
#tactics .order-sentence { background: #1a2029; border-left: 3px solid #ffd200; border-radius: 4px; padding: 8px 10px; font-size: 14px; line-height: 1.4; }
#tactics .order-name { font-weight: 600; margin-bottom: 4px; }
#tactics .chips { display: flex; flex-wrap: wrap; gap: 6px; }
#tactics .order-chip { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 14px; text-align: left; }
#tactics .order-chip.fixed { opacity: 1; border-color: #4a5a70; background: #1c2430; color: #c9d2dc; cursor: default; }
#tactics .steps { margin: 6px 0 10px; padding-left: 22px; line-height: 1.55; }
#tactics .steps li { margin: 3px 0; display: list-item; cursor: default; }
#tactics .steps input { width: 58px; display: inline-block; padding: 1px 4px; margin: 0 2px; }
#tactics .kill-order { margin: 4px 0 8px; padding-left: 24px; }
#tactics .kill-order li { display: list-item; cursor: pointer; padding: 2px 4px; }
#tactics input.switch { width: auto; margin: 0 4px; cursor: pointer; align-self: center; }
#tactics .chip-pair { display: inline-flex; }
#tactics .chip-pair .order-chip { border-radius: 14px 0 0 14px; }
#tactics .chip-pair .order-chip[aria-expanded="true"] { border-color: #ffd200; }
#tactics .chip-drop { border-radius: 0 14px 14px 0; border-left: 0; padding: 4px 9px; }
#tactics .chip-add { border-style: dashed; border-radius: 14px; }
#tactics .chip-open { border: 1px solid #3a4658; border-radius: 6px; padding: 2px 10px 6px; margin-top: 6px; }
#tactics .drag-hint { color: #ffd98a; font-size: 12px; }
#tactics .add.wide { width: 100%; margin: 10px 0; }
#tactics details.more, #tactics details.who { border-top: 1px solid #262e3a; margin-top: 12px; padding-top: 8px; }
#tactics .pair.three { grid-template-columns: 1fr 1fr 1fr; }
#tactics .order-end { margin-top: 14px; }
#tactics button.danger { color: #ffb0a8; border-color: #6b3a38; }
#tactics .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px; }
#tactics .tiles.whats { grid-template-columns: 1fr 1fr; gap: 6px; }
#tactics .tile { display: flex; align-items: center; gap: 9px; text-align: left; padding: 9px 11px; }
#tactics .tile small { color: #8b95a3; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
#tactics .picker { position: fixed; inset: 0; z-index: 20; display: grid; place-items: center; background: rgba(5, 8, 12, .6); }
#tactics .picker-window { width: min(880px, 94vw); max-height: 86vh; display: flex; flex-direction: column; background: #131820; border: 1px solid #3a4658; border-radius: 10px; padding: 14px 18px; box-sizing: border-box; }
#tactics .picker-head { display: flex; justify-content: space-between; align-items: center; }
#tactics .picker h2 { margin: 0; font-size: 18px; color: #ffd200; }
#tactics .picker .sofar { color: #c9d2dc; margin: 6px 0; }
#tactics .picker .filter { margin: 8px 0 2px; }
#tactics .picker-body { overflow: auto; flex: 1; min-height: 0; padding: 4px 2px; }
#tactics .picker-foot { display: flex; padding-top: 10px; }
#tactics .picker-foot .spacer, #tactics .tl-head .spacer { flex: 1; }
#tactics button:focus-visible, #tactics summary:focus-visible, #tactics li:focus-visible { outline: 2px solid #8fb3d9; outline-offset: 1px; }
#tactics .outcome { display: flex; align-items: center; gap: 12px; font-size: 12px; min-height: 26px; }
#tactics .outcome .was { color: #8b95a3; }
#tactics .outcome .better { color: #7fe08f; font-weight: 600; }
#tactics .outcome .worse { color: #ff8a80; font-weight: 600; }
`;
