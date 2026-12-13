import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const resources = join(root, "web/src-tauri/resources");
const windows = process.platform === "win32";

rmSync(resources, { recursive: true, force: true });
mkdirSync(resources, { recursive: true });

// pnpm is a .cmd script on Windows, which only runs through the shell.
const built = spawnSync("pnpm", ["build"], { cwd: root, stdio: "inherit", shell: windows });
if (built.status !== 0) process.exit(built.status ?? 1);

await esbuild.build({
  entryPoints: [join(root, "server/index.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: join(resources, "server.mjs"),
  // Some dependencies are CommonJS and call require(), which an ES module
  // does not have on its own.
  banner: {
    js: 'import { createRequire as __docierRequire } from "node:module"; const require = __docierRequire(import.meta.url);',
  },
});

// The desktop app starts the server with this copy of Node.
const nodeBinary = join(resources, windows ? "node.exe" : "node");
cpSync(process.execPath, nodeBinary);
if (!windows) chmodSync(nodeBinary, 0o755);
cpSync(join(root, "web/dist"), join(resources, "web"), { recursive: true });
