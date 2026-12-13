import { spawnSync } from "node:child_process";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

// The desktop window over the dev servers: changes show as you save, with no
// installer to build. It has its own app id, so it opens beside an installed
// Docier instead of bringing that one forward, and it uses the repo's data/
// folder rather than the installed app's vault.
const root = fileURLToPath(new URL("..", import.meta.url));
const result = spawnSync("tauri", ["dev", "--config", "src-tauri/tauri.dev.json"], {
  cwd: join(root, "web"),
  stdio: "inherit",
  // tauri is a .cmd script on Windows, which only runs through the shell.
  shell: process.platform === "win32",
  env: { ...process.env, PATH: [join(root, "node_modules/.bin"), process.env.PATH].join(delimiter) },
});
process.exit(result.status ?? 1);
