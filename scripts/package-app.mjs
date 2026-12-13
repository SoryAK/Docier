import { spawnSync } from "node:child_process";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

// Each system builds its own installers: Windows makes the per-user setup
// .exe, Linux the .deb and AppImage.
const bundles = { win32: "nsis", linux: "deb,appimage" }[process.platform];
if (!bundles) {
  console.error(`Docier has no installer for ${process.platform} yet.`);
  process.exit(1);
}

const root = fileURLToPath(new URL("..", import.meta.url));
const result = spawnSync(
  "tauri",
  ["build", "--config", "src-tauri/tauri.package.json", "--bundles", bundles],
  {
    cwd: join(root, "web"),
    stdio: "inherit",
    // tauri is a .cmd script on Windows, which only runs through the shell.
    shell: process.platform === "win32",
    env: { ...process.env, PATH: [join(root, "node_modules/.bin"), process.env.PATH].join(delimiter) },
  },
);
process.exit(result.status ?? 1);
