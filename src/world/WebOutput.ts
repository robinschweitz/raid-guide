// The browser's side of Sounds.ts: files through Web Audio, decoded once and kept; music and ambience as streams, since a decoded piece of
// music takes some hundred MB (the client streams what is over 1 MB too, Sound_MaxCacheableSizeInBytes).

import type { Output, Playing } from "./Sounds.ts";

export class WebOutput implements Output {
  readonly #context = new AudioContext();
  readonly #buffers = new Map<string, Promise<AudioBuffer | undefined>>();
  readonly #read: (path: string) => Promise<Uint8Array | undefined>;
  readonly #log: (message: string, error?: unknown) => void;

  constructor(read: (path: string) => Promise<Uint8Array | undefined>, log: (message: string, error?: unknown) => void, signal?: AbortSignal) {
    this.#read = read;
    this.#log = log;
    // A page reached by navigation may start its audio suspended (the browsers' autoplay rule): the first key or click resumes it.
    const resume = () => { if (this.#context.state === "suspended") void this.#context.resume(); };
    const options = signal ? { signal } : {};
    window.addEventListener("keydown", resume, options);
    window.addEventListener("pointerdown", resume, options);
    signal?.addEventListener("abort", () => { void this.#context.close(); });
  }

  get state(): AudioContextState { return this.#context.state; }
  ready(): boolean { return this.#context.state === "running"; }
  prepare(path: string): void { void this.#buffer(path); }

  #buffer(path: string): Promise<AudioBuffer | undefined> {
    let buffer = this.#buffers.get(path);
    if (!buffer) {
      buffer = this.#read(path).then((bytes) => {
        if (!bytes) { this.#log(`no sound file ${path}`); return undefined; }
        return this.#context.decodeAudioData(bytes.slice().buffer);
      }).catch((error: unknown) => { this.#log(`sound ${path}`, error); this.#buffers.delete(path); return undefined; });
      this.#buffers.set(path, buffer);
    }
    return buffer;
  }

  start(path: string, options: Parameters<Output["start"]>[1]): Playing {
    const context = this.#context, gain = context.createGain(), pan = context.createStereoPanner(), asked = performance.now();
    gain.gain.value = options.gain;
    pan.pan.value = options.pan;
    gain.connect(pan).connect(context.destination);
    let over = false, end: (() => void) | undefined;
    const finish = () => { if (over) return; over = true; gain.disconnect(); pan.disconnect(); };
    if (options.stream) {
      const element = new Audio();
      let url = "";
      const close = () => { element.pause(); if (url) URL.revokeObjectURL(url); url = ""; finish(); };
      element.loop = options.loop;
      element.addEventListener("ended", close);
      context.createMediaElementSource(element).connect(gain);
      end = close;
      void this.#read(path).then((bytes) => {
        if (over) return;
        if (!bytes) { this.#log(`no sound file ${path}`); finish(); return; }
        url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: path.toLowerCase().endsWith(".ogg") ? "audio/ogg" : path.toLowerCase().endsWith(".wav") ? "audio/wav" : "audio/mpeg" }));
        element.src = url;
        return element.play();
      }).catch((error: unknown) => { this.#log(`sound ${path}`, error); close(); });
    } else {
      void this.#buffer(path).then((buffer) => {
        if (over) return;
        if (!buffer || performance.now() - asked > options.within) { finish(); return; }
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = options.loop;
        source.playbackRate.value = options.rate;
        source.connect(gain);
        source.addEventListener("ended", finish);
        end = () => { try { source.stop(); } catch { /* already over */ } finish(); };
        source.start();
      });
    }
    return {
      set: (value, side) => { if (over) return; gain.gain.setTargetAtTime(value, context.currentTime, 0.05); pan.pan.setTargetAtTime(side, context.currentTime, 0.05); },
      stop: (fadeMs) => {
        if (over) return;
        if (!end) { finish(); return; }
        gain.gain.setTargetAtTime(0, context.currentTime, fadeMs / 3000);
        const close = end;
        setTimeout(close, fadeMs);
      },
      done: () => over,
    };
  }
}
