// Client files from the gateway, for the editor's and the training page's loaders. A request that fails (the gateway busy, the
// browser out of connections) is asked again: the renderers load a model once, so one lost answer would leave it out for good.

/** The waits before each further try, ms. [I] */
const AGAIN = [300, 1000, 3000];

type Get = (url: string) => Promise<Response>;
type Wait = (ms: number) => Promise<void>;
const plainGet: Get = (url) => fetch(url), pause: Wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function again<T>(once: () => Promise<T>, wait: Wait): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await once(); } catch (error) {
      const ms = AGAIN[i];
      if (ms === undefined) throw error;
      await wait(ms);
    }
  }
}

export function fileReader(gateway: string, locale: string, get: Get = plainGet, wait: Wait = pause): (path: string) => Promise<Uint8Array | undefined> {
  return (path) => again(async () => {
    const response = await get(`${gateway}/v1/${locale}/file?path=${encodeURIComponent(path)}`);
    // Not in the client: an answer, not a failure.
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`gateway answered ${response.status} for ${path}`);
    return new Uint8Array(await response.arrayBuffer());
  }, wait);
}

/** Records of the locale's Spell.dbc. */
export function spellReader<T>(gateway: string, locale: string, get: Get = plainGet, wait: Wait = pause): (ids: readonly number[]) => Promise<T[]> {
  return (ids) => again(async () => {
    const response = await get(`${gateway}/v1/${locale}/spells?ids=${ids.join(",")}`);
    if (!response.ok) throw new Error(`gateway answered ${response.status} for spell records`);
    return (await response.json()) as T[];
  }, wait);
}
