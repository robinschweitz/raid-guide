# What came from the old project

The old project (`F:\wotlk-browser-clean`) is reference material. A part enters this repository
only after the review in [SPEC-M1.md §6](SPEC-M1.md). Every part that did is listed here.

| Here | From | Decision |
| --- | --- | --- |
| `src/locale/ClientLocale.ts` | `src/locale/ClientLocale.ts` on branch `docs/locale-architecture-spec` (written 18 Nov 2026 for the old project, uncommitted there) | Adopted and trimmed: the DBC slot is a plain index here. |
| `src/gateway/ClientArchives.ts` | — | **Not ported.** The old `tools/mpq.mjs` is built around TSWoW patch directories, symlinks and TSWoW rankings. Rewritten for the stock 3.3.5a chain of one locale. One lesson kept: StormLib's `read()` returns a view into the WebAssembly heap that must be copied before the file is closed. |

| `src/net/Sha1.ts`, `src/net/Srp6.ts` | `src/auth/Sha1.ts`, `src/auth/Srp6.ts` (commit `cf3a9c9`) | Ported; hashing made synchronous. Checked against node:crypto and an independent server-side SRP6 computation (`tests/net-crypto.test.ts`). |
| `src/net/AuthProtocol.ts` | `src/auth/AuthProtocol.ts`, `src/auth/login.ts` | Ported. The locale is now required (the old default was `enUS`); PIN/matrix/authenticator accounts are refused with a clear error. |
| `src/net/PacketReader.ts`, `src/net/PacketWriter.ts` | `src/protocol/*` | Reader ported; TSWoW-only readers dropped. The writer was rewritten on a growable `Uint8Array` — and had an argument-evaluation bug (writes into the pre-growth buffer) that the first live login caught; fixed and covered by `tests/packet-io.test.ts`. |
| `src/net/ByteStream.ts` | `src/transport/ByteQueue.ts`, `WebSocketByteStream.ts` | Ported without the synchronous read path. |
| `src/net/WorldConnection.ts` | `src/world/WorldCrypt.ts`, `WorldConnection.ts` | Ported without `tryRead`. |
| `src/net/WorldSession.ts` | `WorldClient.connect`, `SessionProtocol.buildAddonBlock`, `CharacterProtocol.parseCharacterList` | Ported, reduced to what Milestone 1 needs up to the character list. |
| `tools/generate-protocol.ts` | — | New. Reads the enums straight from a sparse AzerothCore checkout in `.azerothcore/`; output git-ignored (GPL-derived). |

| `src/lua/lua51.wasm`, `tools/lua-wasm/*`, `third_party/lua-5.1.5/` | same paths under `src/browser/lua/`, `tools/lua-wasm/`, `third_party/` | Taken as built: PUC Lua 5.1.5 (MIT) plus WoW's number formatting and `bit` library. The wasm's SHA-256 and all 57 source hashes match `tools/lua-wasm/BUILD.json`. Rebuilding needs wasi-sdk 34.0, which is not installed here. |
| `src/lua/LuaWasm.ts` | `src/browser/lua/LuaWasm.ts` | Ported (the loader), old-project path handling removed. |
| `src/lua/Lua.ts` | — | New typed API over the same C exports, replacing the old fengari-shaped facade (`LuaApi.ts`, `LuaShapes.ts`). |
| `src/ui/Xml.ts` | — | New XML parser for interface files; parses every GlueXML file of both locales. |

| `src/world3d/Beam.ts`, `src/data/ChainEffects.ts` | Onixaz/benilla-wotlk `entities/chain_beam/lightning.rs`, `benilla-formats` `spell_visual/chain_effects.rs` | Order of the functions and names of the fields after it, written anew and read against Wow.exe 0x9a8ec0–0x9ab3b0 and 0x7fc5f0. |
| `faceCamera`, `parentFor` in `src/world3d/M2Animation.ts` | Onixaz/benilla-wotlk `crates/benilla-world/src/billboard.rs` | The same rules, written anew after Wow.exe 0x82f0f0. |
| `src/engine/bosses/*/alerts.ts`, `src/training/bossmod/` | DBM (DBM-Core, DBM-Icecrown, DBM-ChamberOfAspects), Omen 3.0.9 | Not ported: which spells they announce, their times and rules were read; code, words, pictures and sounds are our own or the client's. |

## Reviewed and not taken

| Old path | Why not |
| --- | --- |
| `tools/original-mpq-order.mjs` | A diagnostic model of patch order whose comment and code disagree. The order here is the stock one, and the root/locale overlap it would decide was measured as zero (see `ClientArchives.ts`). |
