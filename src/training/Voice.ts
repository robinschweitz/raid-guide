// The boss's voice: the sound file of a yell, as SoundEntries.dbc names it, played through Web Audio.
// creature_text's Sound column is a SoundEntries id (CreatureTextMgr::SendSound sends it as
// SMSG_PLAY_SOUND, which the client plays without position). Each locale's archive holds its own
// recording, so the gateway serves the locale's file.
//
// SoundEntries.dbc (3.3.5a, 30 fields; checked with tools/dump-dbc.ts on 16946 "IC_Marrowgar_WW01"):
//   0 id, 1 sound type, 2 name, 3–12 files, 13–22 their frequencies, 23 directory, 24 volume (float),
//   25 flags, 26 min distance, 27 distance cutoff, 28 EAX, 29 SoundEntriesAdvanced id.
// Every Marrowgar entry names one file; with several, the first is used (the client's pick among
// them is not traced yet). The volume is the entry's, times Sound_MasterVolume's default 1.0.

import { Dbc } from "../data/Dbc.ts";

const FILES = 3, FILE_COUNT = 10, DIRECTORY = 23, VOLUME = 24;

interface Entry { path: string; volume: number }

export class Voice {
  readonly #context = new AudioContext();
  readonly #buffers = new Map<number, Promise<AudioBuffer | undefined>>();
  readonly #entries = new Map<number, Entry>();
  readonly #read: (path: string) => Promise<Uint8Array | undefined>;
  readonly #log: (message: string, error?: unknown) => void;
  enabled = true;
  /** The entries started so far (for checks: the page cannot be listened to). */
  readonly played: number[] = [];

  private constructor(read: (path: string) => Promise<Uint8Array | undefined>, log: (message: string, error?: unknown) => void) {
    this.#read = read;
    this.#log = log;
    // A page reached by navigation may start its audio suspended (the browsers' autoplay rule): the
    // first key or click resumes it.
    const resume = () => { if (this.#context.state === "suspended") void this.#context.resume(); };
    window.addEventListener("keydown", resume);
    window.addEventListener("pointerdown", resume);
  }

  /** Reads SoundEntries.dbc and loads the files of these entries ahead, so a yell plays on time. */
  static async load(ids: readonly number[], read: (path: string) => Promise<Uint8Array | undefined>,
    log: (message: string, error?: unknown) => void): Promise<Voice> {
    const voice = new Voice(read, log);
    const bytes = await read("DBFilesClient\\SoundEntries.dbc");
    if (!bytes) throw new Error("the client has no DBFilesClient\\SoundEntries.dbc");
    const dbc = new Dbc(bytes, "SoundEntries.dbc");
    for (const id of ids) {
      const row = dbc.row(id);
      if (row === undefined) { log(`SoundEntries.dbc has no entry ${id}`); continue; }
      let file = "";
      for (let i = 0; i < FILE_COUNT && !file; i++) if (dbc.u32(row, FILES + i)) file = dbc.string(row, FILES + i);
      if (!file) { log(`SoundEntries.dbc ${id} names no file`); continue; }
      voice.#entries.set(id, { path: `${dbc.string(row, DIRECTORY)}\\${file}`, volume: dbc.f32(row, VOLUME) });
      voice.#buffer(id);
    }
    return voice;
  }

  #buffer(id: number): Promise<AudioBuffer | undefined> {
    let buffer = this.#buffers.get(id);
    if (!buffer) {
      const entry = this.#entries.get(id);
      buffer = entry ? this.#read(entry.path).then(async (bytes) => {
        if (!bytes) { this.#log(`no sound file ${entry.path}`); return undefined; }
        return this.#context.decodeAudioData(bytes.slice().buffer);
      }).catch((error: unknown) => { this.#log(`sound ${id}`, error); return undefined; }) : Promise.resolve(undefined);
      this.#buffers.set(id, buffer);
    }
    return buffer;
  }

  get state(): AudioContextState { return this.#context.state; }

  play(id: number): void {
    if (!this.enabled) return;
    const entry = this.#entries.get(id);
    if (!entry) return;
    void this.#buffer(id).then((buffer) => {
      if (!buffer || !this.enabled) return;
      const source = this.#context.createBufferSource();
      source.buffer = buffer;
      const gain = this.#context.createGain();
      gain.gain.value = entry.volume;
      source.connect(gain).connect(this.#context.destination);
      source.start();
      this.played.push(id);
    });
  }
}
