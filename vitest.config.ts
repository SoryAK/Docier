import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

const alias = { "@core": resolve(import.meta.dirname, "core") };

export default defineConfig({
  resolve: { alias },
  test: {
    pool: "threads",
    projects: [
      {
        resolve: { alias },
        test: {
          name: "core-server",
          environment: "node",
          include: ["core/**/*.test.ts", "server/**/*.test.ts", "relay/**/*.test.ts"],
          exclude: ["**/*.zoned.test.ts", "**/node_modules/**"],
        },
      },
      {
        resolve: { alias },
        test: {
          // Tests of local dates and times, in a zone that is never UTC. A zone
          // can only be set as a process starts, so these run in processes of their own.
          name: "core-zoned",
          environment: "node",
          pool: "forks",
          env: { TZ: "America/New_York" },
          include: ["core/**/*.zoned.test.ts"],
        },
      },
      {
        resolve: { alias },
        test: {
          // Web screens in a browser-like page that talks to the real server code.
          name: "web",
          environment: "./web/src/test/jsdom-node.ts",
          setupFiles: ["./web/src/test/setup-menus.ts"],
          include: ["web/src/**/*.test.tsx"],
        },
      },
    ],
  },
});
