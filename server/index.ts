import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { staticCacheControl } from "./static-cache";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { createHttpProjectionRelay, createHttpRequestRelay } from "./relay-client";
import { exitWhenStdinCloses } from "./stdin-exit";

loadSignInEnv();

const db = openDatabase(process.env.DATABASE_PATH ?? "data/proforna.sqlite");
const relay =
  process.env.RELAY_URL && process.env.RELAY_OWNER_TOKEN
    ? createHttpProjectionRelay(
        process.env.RELAY_URL,
        process.env.RELAY_OWNER_TOKEN,
      )
    : undefined;
const requestRelay =
  process.env.RELAY_URL && process.env.RELAY_OWNER_TOKEN
    ? createHttpRequestRelay(process.env.RELAY_URL, process.env.RELAY_OWNER_TOKEN)
    : undefined;
const app = createApp(db, {
  uploadsDir: process.env.UPLOADS_DIR ?? "data/uploads",
  relay,
  requestRelay,
  relayPublicOrigin: process.env.RELAY_URL ?? null,
});

const staticRoot = process.env.PROFORNA_STATIC_ROOT ?? "web/dist";
if (existsSync(staticRoot)) {
  app.use(
    "/*",
    serveStatic({
      root: staticRoot,
      onFound: (path, c) => c.header("Cache-Control", staticCacheControl(path, staticRoot)),
    }),
  );
}

function loadSignInEnv() {
  for (const path of [join(process.cwd(), ".env"), join(process.cwd(), "..", "nango", "proforna.env")]) {
    loadSignInFile(path);
  }
}

function loadSignInFile(path: string) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq);
    if (!key.startsWith("NANGO_") || process.env[key]) continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

const port = Number(process.env.PORT ?? 3000);
// Only this machine by default. The web dev server forwards /api here, so a
// phone only needs WEB_HOST (see web/vite.config.ts). Set HOST=0.0.0.0 to open
// the API itself.
const hostname = process.env.HOST ?? "127.0.0.1";
const server = serve({ fetch: app.fetch, port, hostname });
console.log(`Docier http://${hostname}:${port}`);

exitWhenStdinCloses(process.stdin, process.env, () => {
  server.close();
  db.close();
  process.exit(0);
});
