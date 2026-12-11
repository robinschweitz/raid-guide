// The combo trainer's bot baseline off the page's thread (stage T2 [Fable, 7 Dec 2026, Q5]): a module Web Worker (main.ts creates it with
// `new Worker(new URL("./baselineWorker.ts", import.meta.url), { type: "module" })`) that answers one BaselineRequest with the baseline or
// the error's message (baseline.ts answerBaseline: the page's locale required, never a fallback). It imports the same engine modules as the
// page, so the same generated data; the engine imports no DOM: it runs here as in Node.

import { answerBaseline, type BaselineRequest } from "../engine/baseline.ts";

addEventListener("message", (event: MessageEvent<BaselineRequest>) => {
  postMessage(answerBaseline(event.data));
});
