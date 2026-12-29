import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { requireWords, type Playbook } from "./src/engine/playbook.ts";
import { heightField, type HeightFieldData } from "./src/engine/heightField.ts";
import { rotationFile, rotationPost } from "./src/engine/rotationStore.ts";
import { RunVersions } from "./tools/run-versions.ts";
import { defineConfig, normalizePath, transformWithEsbuild, type Plugin } from "vite";

/**
 * The tactics editor's store (src/browser/PlaybookEditor.ts), dev server only: GET and POST
 * /__playbook/<boss> read and write server/playbooks/<boss>.json, which the training module's bots
 * follow. Boss names are lower-case letters, digits and dashes.
 */
function playbooks(): Plugin {
  const folder = resolve(import.meta.dirname, "server/playbooks");
  return {
    name: "wotlk-web-playbooks",
    configureServer(server) {
      server.middlewares.use("/__playbook/", (request, response) => {
        const name = (request.url ?? "").replace(/^\//, "").split("?")[0] ?? "";
        if (!/^[a-z0-9-]+$/.test(name)) { response.statusCode = 400; response.end("bad name"); return; }
        const file = resolve(folder, `${name}.json`);
        if (request.method === "GET") {
          readFile(file, "utf8").then((text) => { response.setHeader("content-type", "application/json"); response.end(text); },
            () => { response.statusCode = 404; response.end("no playbook"); });
          return;
        }
        if (request.method !== "POST") { response.statusCode = 405; response.end(); return; }
        let body = "";
        request.on("data", (chunk) => { body += chunk; if (body.length > 1_000_000) request.destroy(); });
        request.on("end", () => {
          try {
            const parsed = JSON.parse(body) as { boss?: string; phases?: unknown };
            if (parsed.boss !== name || !Array.isArray(parsed.phases)) throw new Error("not a playbook for this boss");
            requireWords(parsed as Playbook);
            writeFile(file, `${JSON.stringify(parsed, null, 2)}\n`).then(() => response.end("ok"), (error: unknown) => { response.statusCode = 500; response.end(String(error)); });
          } catch (error) {
            response.statusCode = 400;
            response.end(String(error));
          }
        });
      });
    },
  };
}

/**
 * The rotation editor's store (src/tactics/RotationTab.ts, stage S1d), dev server only: GET and POST /__rotation/<file>
 * read and write server/rotations/<file>.json, by src/engine/rotationStore.ts's rules. A saved rotation does not reload
 * the open pages (handleHotUpdate): the editor holds its own drafts, and the next page load imports the new file. Vite
 * 6.4.3 invalidates the file's modules before the plugins' handleHotUpdate runs (dep-Dm0c1Wj2.js l.38797-38800, the
 * watcher's "change"), and an empty list sends no update (l.39429).
 */
function rotations(): Plugin {
  const folder = resolve(import.meta.dirname, "server/rotations");
  return {
    name: "wotlk-web-rotations",
    handleHotUpdate({ file }) {
      if (normalizePath(file).startsWith(`${normalizePath(folder)}/`)) return [];
    },
    configureServer(server) {
      server.middlewares.use("/__rotation/", (request, response) => {
        const name = (request.url ?? "").replace(/^\//, "").split("?")[0] ?? "";
        const known = rotationFile(name);
        if (known.status !== 200) { response.statusCode = known.status; response.end(known.text); return; }
        const file = resolve(folder, `${name}.json`);
        if (request.method === "GET") {
          readFile(file, "utf8").then((text) => { response.setHeader("content-type", "application/json"); response.end(text); },
            () => { response.statusCode = 404; response.end("no rotation"); });
          return;
        }
        if (request.method !== "POST") { response.statusCode = 405; response.end(); return; }
        let body = "";
        request.on("data", (chunk) => { body += chunk; if (body.length > 1_000_000) request.destroy(); });
        request.on("end", () => {
          const answer = rotationPost(name, body);
          if (answer.write === undefined) { response.statusCode = answer.status; response.end(answer.text); return; }
          writeFile(file, answer.write).then(() => response.end("ok"), (error: unknown) => { response.statusCode = 500; response.end(String(error)); });
        });
      });
    },
  };
}

/**
 * The floor bake's store (src/tactics/groundBake.ts), dev server only: POST /__ground/<boss> writes
 * src/engine/bosses/<boss>/ground.json, the height field the boss module's room stands on.
 */
function grounds(): Plugin {
  const folder = resolve(import.meta.dirname, "src/engine/bosses");
  return {
    name: "wotlk-web-grounds",
    configureServer(server) {
      server.middlewares.use("/__ground/", (request, response) => {
        const name = (request.url ?? "").replace(/^\//, "").split("?")[0] ?? "";
        if (!/^[a-z0-9-]+$/.test(name)) { response.statusCode = 400; response.end("bad name"); return; }
        if (request.method !== "POST") { response.statusCode = 405; response.end(); return; }
        let body = "";
        request.on("data", (chunk) => { body += chunk; if (body.length > 8_000_000) request.destroy(); });
        request.on("end", () => {
          try {
            const data = JSON.parse(body) as HeightFieldData;
            heightField(data); // throws on a field that does not decode to its cells
            mkdir(resolve(folder, name), { recursive: true })
              .then(() => writeFile(resolve(folder, name, "ground.json"), `${JSON.stringify(data)}\n`))
              .then(() => response.end("ok"), (error: unknown) => { response.statusCode = 500; response.end(String(error)); });
          } catch (error) {
            response.statusCode = 400;
            response.end(String(error));
          }
        });
      });
    },
  };
}

/** GET /__run-versions, dev server only: what a run of each boss depends on, as a hash by boss (tools/run-versions.ts), for the tactics editor's store of finished runs. */
function runVersions(): Plugin {
  const versions = new RunVersions(resolve(import.meta.dirname, "src"), async (code, file) =>
    (await transformWithEsbuild(code, file, { loader: "ts", minifyWhitespace: true, legalComments: "none", sourcemap: false, target: "esnext", tsconfigRaw: { compilerOptions: { verbatimModuleSyntax: true } } })).code);
  return {
    name: "wotlk-web-run-versions",
    configureServer(server) {
      server.middlewares.use("/__run-versions", (_request, response) => {
        versions.versions().then((found) => {
          response.setHeader("content-type", "application/json");
          response.end(JSON.stringify(found));
        }).catch((error: unknown) => { response.statusCode = 500; response.end(String(error)); });
      });
    },
  };
}

export default defineConfig({
  plugins: [playbooks(), rotations(), grounds(), runVersions()],
  // The simulator's workers are module workers (runs.ts).
  worker: { format: "es" },
  // The watcher leaves out the agents' worktrees (.claude/worktrees, each with its own .pb-build junction to the AzerothCore source),
  // .pb-build itself and the uwu log cache: watching those trees made the dev server reload on their files and stop answering.
  server: { host: "127.0.0.1", port: 5174, strictPort: true, watch: { ignored: ["**/.claude/**", "**/.pb-build/**", "**/data/uwu-cache/**"] } },
  preview: { host: "127.0.0.1", port: 5174, strictPort: true },
  build: { target: "es2022" },
  // Lua (lua51.wasm) is instantiated with a top-level await.
  esbuild: { target: "es2022" },
  optimizeDeps: { esbuildOptions: { target: "es2022" } },
});
