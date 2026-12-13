import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Each system builds its own installers: Windows makes the per-user setup
// .exe, Linux the .deb and AppImage.
const bundles = { win32: "nsis", linux: "deb,appimage" }[process.platform];
if (!bundles) {
  console.error(`Docier has no installer for ${process.platform} yet.`);
  process.exit(1);
}

const result = spawnSync(
  "pnpm",
  ["exec", "tauri", "build", "--config", "src-tauri/tauri.package.json", "--bundles", bundles],
  {
    cwd: fileURLToPath(new URL("../web", import.meta.url)),
    stdio: "inherit",
    shell: process.platform === "win32",
  },
);
process.exit(result.status ?? 1);
